const CLIENT_TIMEOUT_MS = 65_000;

export async function callAIService<T>(payload: Record<string, unknown>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

    let response: Response;
    try {
        response = await fetch("/api/ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
        });
    } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
            throw new Error(
                "The AI request took too long and timed out. Please try again."
            );
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }

    const result = (await response.json().catch(() => null)) as {
        ok?: boolean;
        data?: T;
        error?: string;
    } | null;

    if (!response.ok || !result?.ok || !result.data) {
        throw new Error(
            result?.error || `AI request failed with status ${response.status}.`
        );
    }

    return result.data;
}
