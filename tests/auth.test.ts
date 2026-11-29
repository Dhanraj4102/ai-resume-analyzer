import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
    expect(getSafeRedirectPath("https://evil.com")).toBe("/");
    expect(getSafeRedirectPath(null)).toBe("/");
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
});
