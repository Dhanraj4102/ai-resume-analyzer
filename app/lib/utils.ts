import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export function formatSize(bytes: number): string {
    if (bytes === 0) return "0 Bytes";

    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB", "TB"];

    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

export const generateUUID = () => crypto.randomUUID();

export function parseAIJsonResponse<T>(rawText: string): T {
    const cleaned = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    const jsonSlice =
        firstBrace !== -1 && lastBrace > firstBrace
            ? cleaned.slice(firstBrace, lastBrace + 1)
            : cleaned;

    return JSON.parse(jsonSlice) as T;
}

export function extractErrorMessage(err: unknown): string {
    if (err instanceof Error) return err.message;
    if (typeof err === "string") return err;
    if (err && typeof err === "object") {
        const obj = err as { error?: { message?: string } | string; message?: string };
        if (typeof obj.error === "string") return obj.error;
        if (
            obj.error &&
            typeof obj.error === "object" &&
            typeof obj.error.message === "string"
        ) {
            return obj.error.message;
        }
        if (typeof obj.message === "string") return obj.message;
        try {
            return JSON.stringify(err);
        } catch {
            return "An unexpected error occurred.";
        }
    }
    return "An unexpected error occurred.";
}
