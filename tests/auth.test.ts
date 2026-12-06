import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AuthValidationError,
  changeUserPassword,
  createLogoutCookie,
  getSafeRedirectPath,
  getSessionUser,
  loginUser,
  registerUser,
  updateUserProfile,
} from "~/lib/auth.server";

let tempDir: string;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "resumind-auth-test-"));
  process.env.RESUMIND_DATA_DIR = tempDir;
});

afterAll(() => {
  delete process.env.RESUMIND_DATA_DIR;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function makeRequest(cookie?: string): Request {
  return new Request("http://localhost:3000/auth", {
    headers: cookie ? { Cookie: cookie } : undefined,
  });
}

function cookiePair(setCookieHeader: string): string {
  return setCookieHeader.split(";")[0];
}

describe("auth.server", () => {
  it("prevents open redirects", () => {
    expect(getSafeRedirectPath("/upload")).toBe("/upload");
    expect(getSafeRedirectPath("/resume/123?tab=draft")).toBe(
      "/resume/123?tab=draft"
    );
    expect(getSafeRedirectPath("//evil.com")).toBe("/");
    expect(getSafeRedirectPath("/\\evil.com")).toBe("/");
    expect(getSafeRedirectPath("https://evil.com")).toBe("/");
    expect(getSafeRedirectPath(null)).toBe("/");
  });

  it("ignores malformed cookies without throwing", async () => {
    const user = await getSessionUser(makeRequest("bad=%E0%A4%A; foo=bar"));
    expect(user).toBeNull();
  });

  it("enforces input length bounds on registration", async () => {
    await expect(
      registerUser(
        {
          name: "Valid Name",
          email: "longpass@example.com",
          password: "a".repeat(200),
        },
        makeRequest()
      )
    ).rejects.toThrowError(AuthValidationError);
  });

  it("registers, validates session cookies, updates profile, changes password, and logs out", async () => {
    const req = makeRequest();
    const { user, cookie } = await registerUser(
      {
        name: "Jane Doe",
        email: "Jane@Example.com",
        password: "password123",
      },
      req
    );

    expect(user.email).toBe("jane@example.com");
    expect(user.name).toBe("Jane Doe");
    expect(cookie).toContain("HttpOnly");

    // Valid cookie resolves user
    const sessionUser = await getSessionUser(makeRequest(cookiePair(cookie)));
    expect(sessionUser).toEqual(user);

    // Tampered cookie is rejected
    const tampered = `${cookiePair(cookie)}tamper`;
    expect(await getSessionUser(makeRequest(tampered))).toBeNull();

    // Duplicate registration fails with 409
    await expect(
      registerUser(
        {
          name: "Jane Clone",
          email: "jane@example.com",
          password: "password123",
        },
        req
      )
    ).rejects.toThrowError(AuthValidationError);

    // Wrong password fails
    await expect(
      loginUser({ email: "jane@example.com", password: "wrong" }, req)
    ).rejects.toThrowError("Invalid email or password.");

    // Valid login succeeds
    const loggedIn = await loginUser(
      { email: "jane@example.com", password: "password123" },
      req
    );
    expect(loggedIn.user.id).toBe(user.id);

    // Update profile
    const updated = await updateUserProfile(
      { userId: user.id, name: "Jane Updated" },
      req
    );
    expect(updated.user.name).toBe("Jane Updated");
    const refreshedUser = await getSessionUser(
      makeRequest(cookiePair(updated.cookie))
    );
    expect(refreshedUser?.name).toBe("Jane Updated");

    // Change password
    await expect(
      changeUserPassword({
        userId: user.id,
        currentPassword: "bad",
        newPassword: "newpassword456",
      })
    ).rejects.toThrowError("Current password is incorrect.");

    await changeUserPassword({
      userId: user.id,
      currentPassword: "password123",
      newPassword: "newpassword456",
    });

    // Previous session cookie is invalidated after password change
    expect(await getSessionUser(makeRequest(cookiePair(updated.cookie)))).toBeNull();

    await expect(
      loginUser({ email: "jane@example.com", password: "password123" }, req)
    ).rejects.toThrowError("Invalid email or password.");

    const relogin = await loginUser(
      { email: "jane@example.com", password: "newpassword456" },
      req
    );
    expect(relogin.user.id).toBe(user.id);

    // Logout cookie expires immediately
    expect(createLogoutCookie(req)).toContain("Max-Age=0");
  });

  it("uses tmpdir fallback on serverless runtimes without crashing", async () => {
    const prevDataDir = process.env.RESUMIND_DATA_DIR;
    const prevVercel = process.env.VERCEL;
    delete process.env.RESUMIND_DATA_DIR;
    process.env.VERCEL = "1";

    const tmpDataDir = path.join(os.tmpdir(), "resumind-data");
    try {
      const req = makeRequest();
      const { user, cookie } = await registerUser(
        {
          name: "Serverless User",
          email: `serverless-${Date.now()}@example.com`,
          password: "password123",
        },
        req
      );
      const sessionUser = await getSessionUser(makeRequest(cookiePair(cookie)));
      expect(sessionUser).toEqual(user);
    } finally {
      if (prevDataDir !== undefined) process.env.RESUMIND_DATA_DIR = prevDataDir;
      else delete process.env.RESUMIND_DATA_DIR;
      if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
      else delete process.env.VERCEL;
      fs.rmSync(tmpDataDir, { recursive: true, force: true });
    }
  });

  it("supports Upstash/Vercel KV REST storage for serverless persistence", async () => {
    const kvStore = new Map<string, string>();
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const args = JSON.parse(String(init?.body || "[]")) as string[];
      const [cmd, key, value, flag] = args;
      if (cmd === "GET") {
        return new Response(
          JSON.stringify({ result: kvStore.get(key) ?? null }),
          { status: 200 }
        );
      }
      if (cmd === "SET") {
        if (flag === "NX" && kvStore.has(key)) {
          return new Response(JSON.stringify({ result: null }), { status: 200 });
        }
        kvStore.set(key, value);
        return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
      }
      if (cmd === "DEL") {
        const existed = kvStore.delete(key) ? 1 : 0;
        return new Response(JSON.stringify({ result: existed }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "Unsupported" }), { status: 400 });
    });

    vi.stubGlobal("fetch", fetchMock);
    process.env.KV_REST_API_URL = "https://mock-kv.upstash.io";
    process.env.KV_REST_API_TOKEN = "mock-token";

    try {
      const req = makeRequest();
      const { user, cookie } = await registerUser(
        {
          name: "KV User",
          email: "kv@example.com",
          password: "password123",
        },
        req
      );
      expect(user.email).toBe("kv@example.com");

      // Duplicate email rejected with 409
      await expect(
        registerUser(
          { name: "KV Dup", email: "kv@example.com", password: "password123" },
          req
        )
      ).rejects.toThrowError(AuthValidationError);

      // Session validation and password change invalidation
      expect(await getSessionUser(makeRequest(cookiePair(cookie)))).toEqual(user);

      await changeUserPassword({
        userId: user.id,
        currentPassword: "password123",
        newPassword: "newpassword456",
      });

      expect(await getSessionUser(makeRequest(cookiePair(cookie)))).toBeNull();

      const relogin = await loginUser(
        { email: "kv@example.com", password: "newpassword456" },
        req
      );
      expect(relogin.user.id).toBe(user.id);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
    }
  });
});
