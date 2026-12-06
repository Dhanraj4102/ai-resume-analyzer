import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_AI_MODELS } from "../../constants";

let envLoadedForPath: string | null = null;
let envWriteQueue: Promise<unknown> = Promise.resolve();

const MODEL_NAME_PATTERN = /^[a-zA-Z0-9._:/-]{1,100}$/;
const BLOCKED_HOSTS = new Set([
    "169.254.169.254",
    "metadata.google.internal",
    "metadata",
    "0.0.0.0",
]);

function enqueueEnvWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = envWriteQueue.then(task, task);
    envWriteQueue = next.catch(() => {});
    return next;
}

export function validateOllamaBaseUrl(rawUrl: string): string {
    const trimmed = (rawUrl || "").trim();
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error(
            "Invalid OLLAMA_BASE_URL. Provide a valid http:// or https:// URL."
        );
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("OLLAMA_BASE_URL must use http:// or https://.");
    }
    if (parsed.username || parsed.password) {
        throw new Error("OLLAMA_BASE_URL must not contain embedded credentials.");
    }

    const host = parsed.hostname.toLowerCase();
    if (
        BLOCKED_HOSTS.has(host) ||
        host.startsWith("169.254.") ||
        host.startsWith("fe80:") ||
        host.startsWith("[fe80:")
    ) {
        throw new Error("OLLAMA_BASE_URL points to a disallowed host.");
    }

    const cleanPath =
        parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
}

export function validateModelName(rawModel: string, label: string): string {
    const trimmed = (rawModel || "").trim();
    if (!MODEL_NAME_PATTERN.test(trimmed)) {
        throw new Error(
            `Invalid ${label} name. Use only letters, numbers, '.', '_', '-', ':', or '/'.`
        );
    }
    return trimmed;
}

export function canManageEnvSettings(request?: Request): boolean {
    const override = process.env.RESUMIND_ALLOW_ENV_UI?.trim().toLowerCase();
    if (override === "true") return true;
    if (override === "false") return false;
    if (process.env.NODE_ENV !== "production") return true;

    if (request) {
        try {
            const hostname = new URL(request.url).hostname.toLowerCase();
            return (
                hostname === "localhost" ||
                hostname === "127.0.0.1" ||
                hostname === "::1" ||
                hostname === "[::1]"
            );
        } catch {
            return false;
        }
    }

    return false;
}

function getEnvPath(): string {
    return (
        process.env.RESUMIND_ENV_PATH?.trim() ||
        path.resolve(process.cwd(), ".env")
    );
}

function parseEnvContent(content: string): Record<string, string> {
    const parsed: Record<string, string> = {};
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;

        const eqIndex = line.indexOf("=");
        if (eqIndex <= 0) continue;

        const key = line.slice(0, eqIndex).trim();
        let value = line.slice(eqIndex + 1).trim();

        if (
            (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
            (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
        ) {
            value = value.slice(1, -1);
        }

        if (key) {
            parsed[key] = value;
        }
    }
    return parsed;
}

export function ensureEnvLoaded(force = false): void {
    const envPath = getEnvPath();
    if (!force && envLoadedForPath === envPath) return;

    envLoadedForPath = envPath;
    try {
        const content = fsSync.readFileSync(envPath, "utf8");
        const parsed = parseEnvContent(content);
        for (const [key, value] of Object.entries(parsed)) {
            if (force || process.env[key] === undefined || process.env[key] === "") {
                process.env[key] = value;
            }
        }
    } catch {
        // .env is optional; ignore if absent
    }
}

function formatEnvValue(value: string): string {
    if (!value) return "";
    if (/[\s#"'`]/.test(value)) {
        return JSON.stringify(value);
    }
    return value;
}

export async function updateEnvSettings(
    updates: Record<string, string>
): Promise<void> {
    for (const [key, value] of Object.entries(updates)) {
        if (!/^[A-Z0-9_]+$/.test(key)) {
            throw new Error(`Invalid environment variable key: ${key}`);
        }
        if (/[\r\n\0]/.test(value)) {
            throw new Error(`Invalid control characters in ${key}.`);
        }
    }

    await enqueueEnvWrite(async () => {
        const envPath = getEnvPath();
        const examplePath = path.resolve(path.dirname(envPath), ".env.example");

        let baseContent = "";
        try {
            baseContent = await fs.readFile(envPath, "utf8");
        } catch {
            try {
                baseContent = await fs.readFile(examplePath, "utf8");
            } catch {
                baseContent = "";
            }
        }

        const lines = baseContent ? baseContent.split(/\r?\n/) : [];
        const seen = new Set<string>();

        const updatedLines = lines.map((line) => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) return line;

            const eqIndex = line.indexOf("=");
            if (eqIndex <= 0) return line;

            const key = line.slice(0, eqIndex).trim();
            if (Object.prototype.hasOwnProperty.call(updates, key)) {
                seen.add(key);
                return `${key}=${formatEnvValue(updates[key])}`;
            }
            return line;
        });

        for (const [key, value] of Object.entries(updates)) {
            if (!seen.has(key)) {
                updatedLines.push(`${key}=${formatEnvValue(value)}`);
            }
        }

        const nextContent = `${updatedLines.join("\n").replace(/\n+$/, "")}\n`;
        await fs.mkdir(path.dirname(envPath), { recursive: true });
        const tempPath = `${envPath}.${crypto.randomUUID()}.tmp`;
        await fs.writeFile(tempPath, nextContent, "utf8");
        await fs.rename(tempPath, envPath);

        for (const [key, value] of Object.entries(updates)) {
            process.env[key] = value;
        }
        envLoadedForPath = envPath;
    });
}

function maskKey(key?: string): string {
    const clean = (key || "").trim();
    if (!clean) return "";
    if (clean.length <= 6) return "••••••";
    return `••••${clean.slice(-4)}`;
}

export interface MaskedAISettings {
    provider: "gemini" | "groq" | "ollama";
    geminiModel: string;
    hasGeminiKey: boolean;
    geminiKeyPreview: string;
    groqModel: string;
    hasGroqKey: boolean;
    groqKeyPreview: string;
    ollamaBaseUrl: string;
    ollamaModel: string;
}

export function getMaskedAISettings(): MaskedAISettings {
    ensureEnvLoaded();

    const explicit = process.env.AI_PROVIDER?.toLowerCase().trim();
    const provider: "gemini" | "groq" | "ollama" =
        explicit === "gemini" || explicit === "groq" || explicit === "ollama"
            ? explicit
            : process.env.GEMINI_API_KEY?.trim()
              ? "gemini"
              : process.env.GROQ_API_KEY?.trim()
                ? "groq"
                : "gemini";

    const geminiKey = process.env.GEMINI_API_KEY?.trim() || "";
    const groqKey = process.env.GROQ_API_KEY?.trim() || "";

    return {
        provider,
        geminiModel: process.env.GEMINI_MODEL?.trim() || DEFAULT_AI_MODELS.gemini,
        hasGeminiKey: Boolean(geminiKey),
        geminiKeyPreview: maskKey(geminiKey),
        groqModel: process.env.GROQ_MODEL?.trim() || DEFAULT_AI_MODELS.groq,
        hasGroqKey: Boolean(groqKey),
        groqKeyPreview: maskKey(groqKey),
        ollamaBaseUrl:
            process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434",
        ollamaModel: process.env.OLLAMA_MODEL?.trim() || DEFAULT_AI_MODELS.ollama,
    };
}
