import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateAIJson, getAIProviderStatus } from "~/lib/ai.server";
import { ensureEnvLoaded } from "~/lib/env.server";

let tempDir: string;
let envPath: string;
const originalEnvKeys: Record<string, string | undefined> = {};
const TRACKED_KEYS = [
    "RESUMIND_ENV_PATH",
    "AI_PROVIDER",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "GROQ_API_KEY",
    "GROQ_MODEL",
    "OLLAMA_BASE_URL",
    "OLLAMA_MODEL",
];

beforeEach(() => {
    for (const key of TRACKED_KEYS) {
        originalEnvKeys[key] = process.env[key];
        delete process.env[key];
    }
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "resumind-ai-test-"));
    envPath = path.join(tempDir, ".env");
    fs.writeFileSync(
        envPath,
        "AI_PROVIDER=gemini\nGEMINI_API_KEY=test-key\nOLLAMA_BASE_URL=http://localhost:11434\n",
        "utf8"
    );
    process.env.RESUMIND_ENV_PATH = envPath;
    ensureEnvLoaded(true);
});

afterEach(() => {
    vi.unstubAllGlobals();
    for (const key of TRACKED_KEYS) {
        if (originalEnvKeys[key] === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = originalEnvKeys[key];
        }
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("ai.server", () => {
    it("defaults Gemini to gemini-3.5-flash-lite", () => {
        const status = getAIProviderStatus();
        expect(status.configured).toBe(true);
        expect(status.provider).toBe("gemini");
        expect(status.model).toBe("gemini-3.5-flash-lite");
    });

    it("ignores Gemini thought parts and parses JSON response", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [
                                    { thought: true, text: "thinking..." },
                                    { text: '{"ok":true}' },
                                ],
                            },
                        },
                    ],
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            )
        );
        vi.stubGlobal("fetch", fetchMock);

        const result = await generateAIJson<{ ok: boolean }>("test prompt");
        expect(result).toEqual({ ok: true });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0][0])).toContain(
            "/models/gemini-3.5-flash-lite:generateContent"
        );
    });

    it("preserves the primary Gemini error when fallback providers also fail", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        error: { message: "Gemini quota exceeded" },
                    }),
                    { status: 429, headers: { "Content-Type": "application/json" } }
                )
            )
            .mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
        vi.stubGlobal("fetch", fetchMock);

        await expect(generateAIJson("test prompt")).rejects.toThrow(
            /gemini failed: Gemini quota exceeded \(Fallback ollama: Could not connect to Ollama/
        );
        warnSpy.mockRestore();
    });

    it("falls back to Ollama when primary Gemini output fails schema validation", async () => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        candidates: [{ content: { parts: [{ text: "{}" }] } }],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                )
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        message: { content: '{"solution":"Rewrote bullet"}' },
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                )
            );
        vi.stubGlobal("fetch", fetchMock);

        const result = await generateAIJson("test prompt", (raw) => {
            const obj = raw as { solution?: string };
            if (!obj.solution) throw new Error("Missing solution");
            return { solution: obj.solution };
        });

        expect(result).toEqual({ solution: "Rewrote bullet" });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        warnSpy.mockRestore();
    });

    it("reports gemini unconfigured instead of defaulting to localhost ollama when no keys or ollama url are set", () => {
        fs.writeFileSync(envPath, "", "utf8");
        delete process.env.AI_PROVIDER;
        delete process.env.GEMINI_API_KEY;
        delete process.env.GROQ_API_KEY;
        delete process.env.OLLAMA_BASE_URL;
        ensureEnvLoaded(true);

        const status = getAIProviderStatus();
        expect(status.configured).toBe(false);
        expect(status.provider).toBe("gemini");
    });

    it("uses a clientAI override when server env keys are absent", async () => {
        fs.writeFileSync(envPath, "", "utf8");
        delete process.env.AI_PROVIDER;
        delete process.env.GEMINI_API_KEY;
        delete process.env.GROQ_API_KEY;
        delete process.env.OLLAMA_BASE_URL;
        ensureEnvLoaded(true);

        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    choices: [{ message: { content: '{"solution":"Client key ok"}' } }],
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            )
        );
        vi.stubGlobal("fetch", fetchMock);

        const result = await generateAIJson<{ solution: string }>(
            "test prompt",
            undefined,
            { provider: "groq", apiKey: "gsk_user_key" }
        );
        expect(result).toEqual({ solution: "Client key ok" });
        expect(String(fetchMock.mock.calls[0][0])).toContain("api.groq.com");
    });
});
