import {
    ensureEnvLoaded,
    validateModelName,
    validateOllamaBaseUrl,
} from "~/lib/env.server";
import { parseAIJsonResponse } from "~/lib/utils";
import { DEFAULT_AI_MODELS } from "../../constants";

export type AIProviderName = "gemini" | "groq" | "ollama";

export interface ClientAIConfig {
    provider: "gemini" | "groq";
    apiKey: string;
    model?: string;
}

export interface AIProviderStatus {
    configured: boolean;
    provider: AIProviderName;
    model: string;
    fallbackProviders?: AIProviderName[];
    message?: string;
}

interface ProviderConfig {
    provider: AIProviderName;
    model: string;
    apiKey?: string;
    baseUrl?: string;
}

const DEFAULT_MODELS: Record<AIProviderName, string> = DEFAULT_AI_MODELS;

const AI_REQUEST_TIMEOUT_MS = 60_000;

async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number = AI_REQUEST_TIMEOUT_MS
): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, {
            ...init,
            signal: controller.signal,
        });
    } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
            throw new Error(
                `AI request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`
            );
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

function buildConfig(provider: AIProviderName): ProviderConfig {
    if (provider === "gemini") {
        return {
            provider,
            model: process.env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini,
            apiKey: process.env.GEMINI_API_KEY?.trim(),
        };
    }

    if (provider === "groq") {
        return {
            provider,
            model: process.env.GROQ_MODEL?.trim() || DEFAULT_MODELS.groq,
            apiKey: process.env.GROQ_API_KEY?.trim(),
        };
    }

    return {
        provider: "ollama",
        model: process.env.OLLAMA_MODEL?.trim() || DEFAULT_MODELS.ollama,
        baseUrl: validateOllamaBaseUrl(
            process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434"
        ),
    };
}

function resolvePrimaryProvider(): AIProviderName {
    ensureEnvLoaded();

    const explicit = process.env.AI_PROVIDER?.toLowerCase().trim() as
        | AIProviderName
        | undefined;

    if (explicit === "gemini" || explicit === "groq" || explicit === "ollama") {
        return explicit;
    }
    if (process.env.GEMINI_API_KEY?.trim()) return "gemini";
    if (process.env.GROQ_API_KEY?.trim()) return "groq";
    if (process.env.OLLAMA_BASE_URL?.trim()) return "ollama";
    return "gemini";
}

function buildClientOverrideConfig(
    override?: ClientAIConfig
): ProviderConfig | null {
    if (!override) return null;
    const apiKey = override.apiKey?.trim();
    if (!apiKey) return null;

    const provider = override.provider === "groq" ? "groq" : "gemini";
    const defaultModel = DEFAULT_MODELS[provider];
    const model = override.model?.trim()
        ? validateModelName(override.model, `${provider.toUpperCase()}_MODEL`)
        : defaultModel;

    return {
        provider,
        model,
        apiKey,
    };
}

function resolveProviderChain(override?: ClientAIConfig): ProviderConfig[] {
    ensureEnvLoaded();

    const clientConfig = buildClientOverrideConfig(override);
    const primaryName = resolvePrimaryProvider();
    const primary = buildConfig(primaryName);
    const chain: ProviderConfig[] = clientConfig ? [clientConfig, primary] : [primary];

    const candidates: AIProviderName[] = ["gemini", "groq", "ollama"];
    for (const name of candidates) {
        if (name === primaryName && !clientConfig) continue;
        if (
            clientConfig &&
            clientConfig.provider === name &&
            primary.provider === name &&
            !primary.apiKey
        ) {
            continue;
        }
        if (name === "gemini" && process.env.GEMINI_API_KEY?.trim()) {
            const cfg = buildConfig("gemini");
            if (!chain.some((c) => c.provider === "gemini" && c.apiKey === cfg.apiKey)) {
                chain.push(cfg);
            }
        } else if (name === "groq" && process.env.GROQ_API_KEY?.trim()) {
            const cfg = buildConfig("groq");
            if (!chain.some((c) => c.provider === "groq" && c.apiKey === cfg.apiKey)) {
                chain.push(cfg);
            }
        } else if (name === "ollama" && process.env.OLLAMA_BASE_URL?.trim()) {
            if (!chain.some((c) => c.provider === "ollama")) {
                chain.push(buildConfig("ollama"));
            }
        }
    }

    return chain;
}

export function getAIProviderStatus(): AIProviderStatus {
    const chain = resolveProviderChain();
    const primary = chain[0];
    const fallbackProviders = chain.slice(1).map((c) => c.provider);

    if (primary.provider === "gemini" && !primary.apiKey) {
        return {
            configured: false,
            provider: "gemini",
            model: primary.model,
            fallbackProviders,
            message:
                "GEMINI_API_KEY is not configured. Add it in Environment Variables (or save your personal key in Account Settings).",
        };
    }

    if (primary.provider === "groq" && !primary.apiKey) {
        return {
            configured: false,
            provider: "groq",
            model: primary.model,
            fallbackProviders,
            message:
                "GROQ_API_KEY is not configured. Add it in Environment Variables (or save your personal key in Account Settings).",
        };
    }

    return {
        configured: true,
        provider: primary.provider,
        model: primary.model,
        fallbackProviders,
    };
}

async function callGemini(
    prompt: string,
    model: string,
    apiKey: string
): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.3,
                maxOutputTokens: 4096,
            },
        }),
    });

    const payload = (await response.json().catch(() => null)) as {
        candidates?: {
            content?: { parts?: { text?: string; thought?: boolean }[] };
        }[];
        error?: { message?: string };
    } | null;

    if (!response.ok) {
        throw new Error(
            payload?.error?.message ||
                `Gemini API error (${response.status}). Check your GEMINI_API_KEY and quota.`
        );
    }

    const parts = payload?.candidates?.[0]?.content?.parts || [];
    const text =
        parts
            .filter((part) => !part.thought && typeof part.text === "string")
            .map((part) => part.text)
            .join("") || parts.find((part) => typeof part.text === "string")?.text;

    if (!text) {
        throw new Error("Gemini returned an empty response.");
    }

    return text;
}

async function callGroq(
    prompt: string,
    model: string,
    apiKey: string
): Promise<string> {
    const response = await fetchWithTimeout(
        "https://api.groq.com/openai/v1/chat/completions",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [{ role: "user", content: prompt }],
                response_format: { type: "json_object" },
                temperature: 0.3,
                max_tokens: 4096,
            }),
        }
    );

    const payload = (await response.json().catch(() => null)) as {
        choices?: { message?: { content?: string } }[];
        error?: { message?: string };
    } | null;

    if (!response.ok) {
        throw new Error(
            payload?.error?.message ||
                `Groq API error (${response.status}). Check your GROQ_API_KEY.`
        );
    }

    const text = payload?.choices?.[0]?.message?.content;
    if (!text) {
        throw new Error("Groq returned an empty response.");
    }

    return text;
}

async function callOllama(
    prompt: string,
    model: string,
    baseUrl: string
): Promise<string> {
    let response: Response;
    try {
        response = await fetchWithTimeout(`${baseUrl}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model,
                messages: [{ role: "user", content: prompt }],
                format: "json",
                stream: false,
                options: {
                    temperature: 0.3,
                    num_predict: 4096,
                },
            }),
        });
    } catch (err) {
        if (err instanceof Error && err.message.includes("timed out")) {
            throw err;
        }
        throw new Error(
            `Could not connect to Ollama at ${baseUrl}. Make sure Ollama is running ("ollama serve") or configure GEMINI_API_KEY / GROQ_API_KEY in .env.`
        );
    }

    const payload = (await response.json().catch(() => null)) as {
        message?: { content?: string };
        error?: string;
    } | null;

    if (!response.ok) {
        throw new Error(
            payload?.error ||
                `Ollama error (${response.status}). Ensure model "${model}" is pulled ("ollama pull ${model}").`
        );
    }

    const text = payload?.message?.content;
    if (!text) {
        throw new Error("Ollama returned an empty response.");
    }

    return text;
}

async function invokeProvider(
    config: ProviderConfig,
    prompt: string
): Promise<string> {
    if (config.provider === "gemini") {
        return callGemini(prompt, config.model, config.apiKey!);
    }
    if (config.provider === "groq") {
        return callGroq(prompt, config.model, config.apiKey!);
    }
    return callOllama(prompt, config.model, config.baseUrl!);
}

export async function generateAIJson<T>(
    prompt: string,
    validator?: (raw: unknown) => T,
    override?: ClientAIConfig
): Promise<T> {
    const clientConfig = buildClientOverrideConfig(override);
    const status = getAIProviderStatus();
    if (!status.configured && !clientConfig) {
        throw new Error(status.message || "AI provider is not configured.");
    }

    const chain = resolveProviderChain(override);
    const errors: { provider: AIProviderName; error: Error }[] = [];

    for (let i = 0; i < chain.length; i++) {
        const config = chain[i];
        if (config.provider !== "ollama" && !config.apiKey) {
            continue;
        }
        try {
            const rawText = await invokeProvider(config, prompt);
            let parsed: unknown;
            try {
                parsed = parseAIJsonResponse<unknown>(rawText);
            } catch {
                throw new Error(
                    `AI (${config.provider}) returned invalid JSON. Please try again.`
                );
            }
            return validator ? validator(parsed) : (parsed as T);
        } catch (err) {
            const providerError =
                err instanceof Error
                    ? err
                    : new Error(`AI provider ${config.provider} failed.`);
            errors.push({ provider: config.provider, error: providerError });
            if (i < chain.length - 1) {
                console.warn(
                    `[AI Fallback] ${config.provider} failed (${providerError.message}); trying ${chain[i + 1].provider}...`
                );
            }
        }
    }

    if (errors.length === 1) {
        throw errors[0].error;
    }

    if (errors.length > 1) {
        const [primary, ...fallbacks] = errors;
        const fallbackSummary = fallbacks
            .map((entry) => `${entry.provider}: ${entry.error.message}`)
            .join("; ");
        throw new Error(
            `${primary.provider} failed: ${primary.error.message} (Fallback ${fallbackSummary})`
        );
    }

    throw new Error("All configured AI providers failed.");
}

export async function testAIProviderConnection(
    override?: ClientAIConfig
): Promise<{
    provider: AIProviderName;
    model: string;
    latencyMs: number;
}> {
    const clientConfig = buildClientOverrideConfig(override);
    const status = getAIProviderStatus();
    if (!status.configured && !clientConfig) {
        throw new Error(status.message || "AI provider is not configured.");
    }

    const primary = clientConfig || resolveProviderChain()[0];
    const started = Date.now();
    const rawText = await invokeProvider(
        primary,
        'Return strictly valid JSON: {"ok": true}'
    );
    parseAIJsonResponse<{ ok?: boolean }>(rawText);

    return {
        provider: primary.provider,
        model: primary.model,
        latencyMs: Date.now() - started,
    };
}
