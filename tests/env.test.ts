import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ensureEnvLoaded,
  getMaskedAISettings,
  updateEnvSettings,
  validateModelName,
  validateOllamaBaseUrl,
} from "~/lib/env.server";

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

beforeAll(() => {
  for (const key of TRACKED_KEYS) {
    originalEnvKeys[key] = process.env[key];
    delete process.env[key];
  }
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "resumind-env-test-"));
  envPath = path.join(tempDir, ".env");
  fs.writeFileSync(
    envPath,
    "# Header comment\nAI_PROVIDER=gemini\nGEMINI_API_KEY=\nGEMINI_MODEL=gemini-3.5-flash-lite\n",
    "utf8"
  );
  process.env.RESUMIND_ENV_PATH = envPath;
});

afterAll(() => {
  for (const key of TRACKED_KEYS) {
    if (originalEnvKeys[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnvKeys[key];
    }
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("env.server", () => {
  it("loads .env into process.env and masks API keys safely", async () => {
    ensureEnvLoaded(true);
    expect(process.env.AI_PROVIDER).toBe("gemini");
    expect(getMaskedAISettings().hasGeminiKey).toBe(false);

    await updateEnvSettings({
      AI_PROVIDER: "groq",
      GEMINI_API_KEY: "AIzaSyTest123456",
      GROQ_API_KEY: "gsk_test_987654",
    });

    const masked = getMaskedAISettings();
    expect(masked.provider).toBe("groq");
    expect(masked.hasGeminiKey).toBe(true);
    expect(masked.geminiKeyPreview).toBe("••••3456");
    expect(masked.hasGroqKey).toBe(true);
    expect(masked.groqKeyPreview).toBe("••••7654");

    const diskContent = fs.readFileSync(envPath, "utf8");
    expect(diskContent).toContain("# Header comment");
    expect(diskContent).toContain("AI_PROVIDER=groq");
    expect(diskContent).toContain("GROQ_API_KEY=gsk_test_987654");
  });

  it("validates Ollama URLs and model names safely", () => {
    expect(validateOllamaBaseUrl("http://localhost:11434/")).toBe(
      "http://localhost:11434"
    );
    expect(() => validateOllamaBaseUrl("file:///etc/passwd")).toThrow();
    expect(() => validateOllamaBaseUrl("http://169.254.169.254/latest")).toThrow();
    expect(() => validateOllamaBaseUrl("http://user:pass@localhost:11434")).toThrow();

    expect(validateModelName("qwen2.5:7b", "OLLAMA_MODEL")).toBe("qwen2.5:7b");
    expect(() => validateModelName("bad model\nKEY=1", "OLLAMA_MODEL")).toThrow();
  });
});
