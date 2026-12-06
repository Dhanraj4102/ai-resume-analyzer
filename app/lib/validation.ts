const MAX_RESUME_INPUT_CHARS = 100_000;
const MAX_JOB_TITLE_CHARS = 300;
const MAX_JOB_DESC_INPUT_CHARS = 30_000;
const MAX_USER_NOTES_CHARS = 10_000;
const MAX_SHORT_FIELD_CHARS = 1_000;
const MAX_API_KEY_CHARS = 256;
const MODEL_NAME_PATTERN = /^[a-zA-Z0-9._:/-]{1,100}$/;

export interface ClientAIConfigPayload {
    provider: "gemini" | "groq";
    apiKey: string;
    model?: string;
}

export type AIRequestPayload =
    | {
          task: "feedback";
          resumeText: string;
          jobTitle?: string;
          jobDescription?: string;
          clientAI?: ClientAIConfigPayload;
      }
    | {
          task: "solution";
          resumeText: string;
          category: string;
          tip: string;
          explanation?: string;
          originalSnippet?: string;
          jobTitle?: string;
          jobDescription?: string;
          userContext?: string;
          clientAI?: ClientAIConfigPayload;
      }
    | {
          task: "draft";
          resumeText: string;
          jobTitle?: string;
          jobDescription?: string;
          feedback: Feedback;
          userNotes?: string;
          clientAI?: ClientAIConfigPayload;
      };

export class PayloadValidationError extends Error {
    status: number;
    constructor(message: string, status = 400) {
        super(message);
        this.name = "PayloadValidationError";
        this.status = status;
    }
}

export type ScoreTier = "strong" | "good" | "needs-work";

export function clampScore(value: unknown, fallback = 0): number {
    const num =
        typeof value === "number"
            ? value
            : typeof value === "string" && value.trim() !== ""
              ? Number(value)
              : NaN;
    if (!Number.isFinite(num)) return fallback;
    return Math.max(0, Math.min(100, Math.round(num)));
}

export function getScoreTier(score: number): ScoreTier {
    const safeScore = clampScore(score);
    if (safeScore >= 70) return "strong";
    if (safeScore >= 50) return "good";
    return "needs-work";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toOptionalString(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
}

function toStringArray(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const items = value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean);
    return items.length > 0 ? items : undefined;
}

function normalizeATSTips(rawTips: unknown): ATSTip[] {
    if (!Array.isArray(rawTips)) return [];
    const tips: ATSTip[] = [];

    for (const item of rawTips) {
        if (!isPlainObject(item)) continue;
        const tipText = toOptionalString(item.tip);
        if (!tipText) continue;

        const type: "good" | "improve" =
            item.type === "good" ? "good" : "improve";
        const normalized: ATSTip = {
            type,
            tip: tipText,
        };
        const solution = toOptionalString(item.solution);
        if (solution) normalized.solution = solution;
        const missingKeywords = toStringArray(item.missingKeywords);
        if (missingKeywords) normalized.missingKeywords = missingKeywords;

        tips.push(normalized);
    }

    return tips;
}

function normalizeCategory(rawCategory: unknown): FeedbackCategory {
    if (!isPlainObject(rawCategory)) {
        return { score: 0, tips: [] };
    }

    const tips: FeedbackTip[] = [];
    if (Array.isArray(rawCategory.tips)) {
        for (const item of rawCategory.tips) {
            if (!isPlainObject(item)) continue;
            const tipText = toOptionalString(item.tip);
            if (!tipText) continue;

            const type: "good" | "improve" =
                item.type === "good" ? "good" : "improve";
            const explanation =
                toOptionalString(item.explanation) ||
                "Review this item against the target job description.";

            const normalized: FeedbackTip = {
                type,
                tip: tipText,
                explanation,
            };
            const originalSnippet = toOptionalString(item.originalSnippet);
            if (originalSnippet) normalized.originalSnippet = originalSnippet;
            const solution = toOptionalString(item.solution);
            if (solution) normalized.solution = solution;

            tips.push(normalized);
        }
    }

    return {
        score: clampScore(rawCategory.score, 0),
        tips,
    };
}

export function normalizeFeedback(raw: unknown): Feedback {
    if (!isPlainObject(raw)) {
        throw new Error("AI response must be a JSON object.");
    }

    const hasAnySection =
        isPlainObject(raw.ATS) ||
        isPlainObject(raw.toneAndStyle) ||
        isPlainObject(raw.content) ||
        isPlainObject(raw.structure) ||
        isPlainObject(raw.skills);

    if (!hasAnySection) {
        throw new Error(
            "AI response did not include valid resume feedback categories."
        );
    }

    const atsRaw = isPlainObject(raw.ATS) ? raw.ATS : {};
    const ats: Feedback["ATS"] = {
        score: clampScore(atsRaw.score, 0),
        tips: normalizeATSTips(atsRaw.tips),
    };

    const toneAndStyle = normalizeCategory(raw.toneAndStyle);
    const content = normalizeCategory(raw.content);
    const structure = normalizeCategory(raw.structure);
    const skills = normalizeCategory(raw.skills);

    const computedAverage = Math.round(
        (ats.score +
            toneAndStyle.score +
            content.score +
            structure.score +
            skills.score) /
            5
    );

    const overallScore =
        typeof raw.overallScore === "number" && Number.isFinite(raw.overallScore)
            ? clampScore(raw.overallScore)
            : computedAverage;

    return {
        overallScore,
        ATS: ats,
        toneAndStyle,
        content,
        structure,
        skills,
    };
}

export function normalizeSolution(raw: unknown): GeneratedSolution {
    if (!isPlainObject(raw)) {
        throw new Error("AI response must be a JSON object.");
    }

    const solution = toOptionalString(raw.solution);
    if (!solution) {
        throw new Error("AI response did not include a solution.");
    }

    const result: GeneratedSolution = { solution };
    const originalSnippet = toOptionalString(raw.originalSnippet);
    if (originalSnippet) result.originalSnippet = originalSnippet;
    const missingKeywords = toStringArray(raw.missingKeywords);
    if (missingKeywords) result.missingKeywords = missingKeywords;

    return result;
}

export function normalizeImprovedDraft(raw: unknown): {
    markdown: string;
    changesSummary: string[];
} {
    if (!isPlainObject(raw)) {
        throw new Error("AI response must be a JSON object.");
    }

    const markdown = toOptionalString(raw.markdown);
    if (!markdown) {
        throw new Error("AI response did not include the rewritten resume.");
    }

    return {
        markdown,
        changesSummary: toStringArray(raw.changesSummary) || [],
    };
}

function readOptionalBoundedString(
    value: unknown,
    fieldName: string,
    maxChars: number
): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") {
        throw new PayloadValidationError(`${fieldName} must be a string.`);
    }
    if (value.length > maxChars) {
        throw new PayloadValidationError(
            `${fieldName} exceeds the ${maxChars.toLocaleString()} character limit.`
        );
    }
    return value;
}

function validateOptionalClientAI(
    rawClientAI: unknown
): ClientAIConfigPayload | undefined {
    if (rawClientAI === undefined || rawClientAI === null) return undefined;
    if (!isPlainObject(rawClientAI)) {
        throw new PayloadValidationError("Invalid clientAI configuration.");
    }

    const provider = rawClientAI.provider;
    if (provider !== "gemini" && provider !== "groq") {
        throw new PayloadValidationError(
            "Personal AI provider must be gemini or groq."
        );
    }

    if (
        typeof rawClientAI.apiKey !== "string" ||
        !rawClientAI.apiKey.trim()
    ) {
        throw new PayloadValidationError("Personal API key is required.");
    }
    const apiKey = rawClientAI.apiKey.trim();
    if (apiKey.length > MAX_API_KEY_CHARS || /[\r\n\0]/.test(apiKey)) {
        throw new PayloadValidationError("Invalid API key format.");
    }

    let model: string | undefined;
    if (rawClientAI.model !== undefined && rawClientAI.model !== null) {
        if (typeof rawClientAI.model !== "string") {
            throw new PayloadValidationError("Model name must be a string.");
        }
        const trimmedModel = rawClientAI.model.trim();
        if (trimmedModel) {
            if (!MODEL_NAME_PATTERN.test(trimmedModel)) {
                throw new PayloadValidationError("Invalid model name.");
            }
            model = trimmedModel;
        }
    }

    return { provider, apiKey, model };
}

export function validateAIRequestBody(raw: unknown): AIRequestPayload {
    if (!isPlainObject(raw)) {
        throw new PayloadValidationError("Invalid request payload.");
    }

    const task = raw.task;
    if (task !== "feedback" && task !== "solution" && task !== "draft") {
        throw new PayloadValidationError("Unsupported AI task.");
    }

    if (typeof raw.resumeText !== "string" || !raw.resumeText.trim()) {
        throw new PayloadValidationError("Extracted resume text is required.");
    }
    if (raw.resumeText.length > MAX_RESUME_INPUT_CHARS) {
        throw new PayloadValidationError(
            `Resume text exceeds the ${MAX_RESUME_INPUT_CHARS.toLocaleString()} character limit.`
        );
    }

    const jobTitle = readOptionalBoundedString(
        raw.jobTitle,
        "jobTitle",
        MAX_JOB_TITLE_CHARS
    );
    const jobDescription = readOptionalBoundedString(
        raw.jobDescription,
        "jobDescription",
        MAX_JOB_DESC_INPUT_CHARS
    );
    const clientAI = validateOptionalClientAI(raw.clientAI);

    if (task === "feedback") {
        return {
            task,
            resumeText: raw.resumeText,
            jobTitle,
            jobDescription,
            clientAI,
        };
    }

    if (task === "solution") {
        const category = readOptionalBoundedString(
            raw.category,
            "category",
            MAX_SHORT_FIELD_CHARS
        )?.trim();
        const tip = readOptionalBoundedString(
            raw.tip,
            "tip",
            MAX_USER_NOTES_CHARS
        )?.trim();

        if (!category || !tip) {
            throw new PayloadValidationError("Category and tip are required.");
        }

        return {
            task,
            resumeText: raw.resumeText,
            category,
            tip,
            explanation: readOptionalBoundedString(
                raw.explanation,
                "explanation",
                MAX_USER_NOTES_CHARS
            ),
            originalSnippet: readOptionalBoundedString(
                raw.originalSnippet,
                "originalSnippet",
                MAX_USER_NOTES_CHARS
            ),
            jobTitle,
            jobDescription,
            userContext: readOptionalBoundedString(
                raw.userContext,
                "userContext",
                MAX_USER_NOTES_CHARS
            ),
            clientAI,
        };
    }

    if (!isPlainObject(raw.feedback)) {
        throw new PayloadValidationError("Feedback context is required.");
    }

    return {
        task: "draft",
        resumeText: raw.resumeText,
        jobTitle,
        jobDescription,
        feedback: normalizeFeedback(raw.feedback),
        userNotes: readOptionalBoundedString(
            raw.userNotes,
            "userNotes",
            MAX_USER_NOTES_CHARS
        ),
        clientAI,
    };
}
