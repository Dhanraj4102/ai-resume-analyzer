import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerUser } from "~/lib/auth.server";
import { ensureEnvLoaded } from "~/lib/env.server";
import { action, loader } from "~/routes/api.ai";

let dataDir: string;
let envDir: string;
let authCookie = "";

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "resumind-api-data-"));
  envDir = fs.mkdtempSync(path.join(os.tmpdir(), "resumind-api-env-"));
  const envPath = path.join(envDir, ".env");
  fs.writeFileSync(
    envPath,
    "AI_PROVIDER=gemini\nGEMINI_API_KEY=test-key\n",
    "utf8"
  );
  process.env.RESUMIND_DATA_DIR = dataDir;
  process.env.RESUMIND_ENV_PATH = envPath;
  ensureEnvLoaded(true);

  const { cookie } = await registerUser(
    {
      name: "API Tester",
      email: "tester@example.com",
      password: "password123",
    },
    new Request("http://localhost:3000/auth")
  );
  authCookie = cookie.split(";")[0];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(() => {
  delete process.env.RESUMIND_DATA_DIR;
  delete process.env.RESUMIND_ENV_PATH;
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(envDir, { recursive: true, force: true });
});

describe("/api/ai route", () => {
  it("rejects unauthenticated requests", async () => {
    const loaderRes = await loader({
      request: new Request("http://localhost:3000/api/ai"),
      params: {},
      context: {},
      unstable_pattern: "/api/ai",
    } as never);
    expect(loaderRes.status).toBe(401);

    const actionRes = await action({
      request: new Request("http://localhost:3000/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task: "feedback", resumeText: "Hello" }),
      }),
      params: {},
      context: {},
      unstable_pattern: "/api/ai",
    } as never);
    expect(actionRes.status).toBe(401);
  });

  it("returns 400 for invalid payloads", async () => {
    const res = await action({
      request: new Request("http://localhost:3000/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: authCookie,
        },
        body: JSON.stringify({ task: "feedback", resumeText: "" }),
      }),
      params: {},
      context: {},
      unstable_pattern: "/api/ai",
    } as never);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; error: string };
    expect(body.ok).toBe(false);
    expect(body.error).toContain("Extracted resume text is required");
  });

  it("normalizes feedback responses for authenticated users", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      ATS: { score: 82, tips: [{ type: "good", tip: "Clean layout" }] },
                      toneAndStyle: { score: 75, tips: [] },
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await action({
      request: new Request("http://localhost:3000/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: authCookie,
        },
        body: JSON.stringify({
          task: "feedback",
          resumeText: "Senior Software Engineer with React and Node.js",
          jobTitle: "Staff Engineer",
        }),
      }),
      params: {},
      context: {},
      unstable_pattern: "/api/ai",
    } as never);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; data: Feedback };
    expect(body.ok).toBe(true);
    expect(body.data.ATS.score).toBe(82);
    expect(body.data.content).toEqual({ score: 0, tips: [] });
  });

  it("rejects invalid clientAI overrides with 400", async () => {
    const res = await action({
      request: new Request("http://localhost:3000/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: authCookie,
        },
        body: JSON.stringify({
          task: "feedback",
          resumeText: "Resume text",
          clientAI: { provider: "ollama", apiKey: "secret" },
        }),
      }),
      params: {},
      context: {},
      unstable_pattern: "/api/ai",
    } as never);

    expect(res.status).toBe(400);
  });
});
