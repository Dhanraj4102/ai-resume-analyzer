import type { Route } from "./+types/api.ai";
import { generateAIJson, getAIProviderStatus } from "~/lib/ai.server";
import { getSessionUser } from "~/lib/auth.server";
import { extractErrorMessage } from "~/lib/utils";
import {
    normalizeFeedback,
    normalizeImprovedDraft,
    normalizeSolution,
    PayloadValidationError,
    validateAIRequestBody,
} from "~/lib/validation";
import {
    prepareImprovedResumeInstructions,
    prepareInstructions,
    prepareSolutionInstructions,
} from "../../constants";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function loader({ request }: Route.LoaderArgs) {
    const user = await getSessionUser(request);
    if (!user) {
        return Response.json(
            { configured: false, error: "Unauthorized" },
            { status: 401, headers: NO_STORE_HEADERS }
        );
    }
    return Response.json(getAIProviderStatus(), { headers: NO_STORE_HEADERS });
}

export async function action({ request }: Route.ActionArgs) {
    if (request.method !== "POST") {
        return Response.json(
            { ok: false, error: "Method not allowed" },
            { status: 405, headers: NO_STORE_HEADERS }
        );
    }

    const user = await getSessionUser(request);
    if (!user) {
        return Response.json(
            { ok: false, error: "Please sign in to use AI analysis." },
            { status: 401, headers: NO_STORE_HEADERS }
        );
    }

    try {
        let rawBody: unknown;
        try {
            rawBody = await request.json();
        } catch {
            throw new PayloadValidationError("Invalid JSON request body.");
        }

        const body = validateAIRequestBody(rawBody);

        if (body.task === "feedback") {
            const prompt = prepareInstructions({
                resumeText: body.resumeText,
                jobTitle: body.jobTitle || "",
                jobDescription: body.jobDescription || "",
            });
            const data = await generateAIJson<Feedback>(
                prompt,
                normalizeFeedback,
                body.clientAI
            );
            return Response.json({ ok: true, data }, { headers: NO_STORE_HEADERS });
        }

        if (body.task === "solution") {
            const prompt = prepareSolutionInstructions({
                resumeText: body.resumeText,
                category: body.category,
                tip: body.tip,
                explanation: body.explanation,
                originalSnippet: body.originalSnippet,
                jobTitle: body.jobTitle,
                jobDescription: body.jobDescription,
                userContext: body.userContext,
            });
            const data = await generateAIJson<GeneratedSolution>(
                prompt,
                normalizeSolution,
                body.clientAI
            );
            return Response.json({ ok: true, data }, { headers: NO_STORE_HEADERS });
        }

        const prompt = prepareImprovedResumeInstructions({
            resumeText: body.resumeText,
            jobTitle: body.jobTitle,
            jobDescription: body.jobDescription,
            feedback: body.feedback,
            userNotes: body.userNotes,
        });
        const data = await generateAIJson<{
            markdown: string;
            changesSummary: string[];
        }>(prompt, normalizeImprovedDraft, body.clientAI);
        return Response.json({ ok: true, data }, { headers: NO_STORE_HEADERS });
    } catch (err) {
        const status = err instanceof PayloadValidationError ? err.status : 500;
        return Response.json(
            { ok: false, error: extractErrorMessage(err) },
            { status, headers: NO_STORE_HEADERS }
        );
    }
}
