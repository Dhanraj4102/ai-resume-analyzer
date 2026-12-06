export interface ClientAISettings {
    provider: "gemini" | "groq";
    apiKey: string;
    model?: string;
}

function getStorageKey(userId: string): string {
    return `resumind:client-ai:${userId}`;
}

export function getClientAISettings(userId: string): ClientAISettings | null {
    if (typeof window === "undefined" || !userId) return null;
    try {
        const raw = window.localStorage.getItem(getStorageKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ClientAISettings>;
        if (
            (parsed.provider !== "gemini" && parsed.provider !== "groq") ||
            typeof parsed.apiKey !== "string" ||
            !parsed.apiKey.trim()
        ) {
            return null;
        }
        return {
            provider: parsed.provider,
            apiKey: parsed.apiKey.trim(),
            model:
                typeof parsed.model === "string" && parsed.model.trim()
                    ? parsed.model.trim()
                    : undefined,
        };
    } catch {
        return null;
    }
}

export function saveClientAISettings(
    userId: string,
    settings: ClientAISettings
): void {
    if (typeof window === "undefined" || !userId) return;
    const cleanKey = settings.apiKey.trim();
    if (!cleanKey) {
        clearClientAISettings(userId);
        return;
    }
    const payload: ClientAISettings = {
        provider: settings.provider === "groq" ? "groq" : "gemini",
        apiKey: cleanKey,
        model: settings.model?.trim() || undefined,
    };
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(payload));
}

export function clearClientAISettings(userId: string): void {
    if (typeof window === "undefined" || !userId) return;
    try {
        window.localStorage.removeItem(getStorageKey(userId));
    } catch {
        // Ignore storage errors
    }
}
