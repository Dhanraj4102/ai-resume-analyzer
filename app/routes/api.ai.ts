import type { Route } from "./+types/api.ai";
import { generateAIJson, getAIProviderStatus } from "~/lib/ai.server";
import { getSessionUser } from "~/lib/auth.server";
import { extractErrorMessage } from "~/lib/utils";
import {
    prepareImprovedResumeInstructions,
    prepareInstructions,
    prepareSolutionInstructions,
} from "../../constants";

type AIRequestPayload =
    | {
          task: "feedback";
          resumeText: string;
          jobTitle?: string;
          jobDescription?: string;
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
      }
    | {
          task: "draft";
          resumeText: string;
          jobTitle?: string;
          jobDescription?: string;
          feedback: Feedback;
          userNotes?: string;
      };

export async function loader({ request }: Route.LoaderArgs) {
    const user = await getSessionUser(request);
    if (!user) {
        return Response.json(
            { configured: false, error: "Unauthorized" },
            { status: 401 }
        );
    }
    return Response.json(getAIProviderStatus());
}

export async function action({ request }: Route.ActionArgs) {
    if (request.method !== "POST") {
        return Response.json(
            { ok: false, error: "Method not allowed" },
            { status: 405 }
        );
    }

    const user = await getSessionUser(request);
    if (!user) {
        return Response.json(
            { ok: false, error: "Please sign in to use AI analysis." },
            { status: 401 }
        );
    }

    try {
        const body = (await request.json()) as Partial<AIRequestPayload>;

        if (!body || typeof body !== "object" || !body.task) {
            return Response.json(
                { ok: false, error: "Invalid request payload." },
                { status: 400 }
            );
        }

        if (!body.resumeText || typeof body.resumeText !== "string") {
            return Response.json(
                { ok: false, error: "Extracted resume text is required." },
                { status: 400 }
            );
        }

        if (body.task === "feedback") {
            const prompt = prepareInstructions({
                resumeText: body.resumeText,
                jobTitle: body.jobTitle || "",
                jobDescription: body.jobDescription || "",
            });
            const data = await generateAIJson<Feedback>(prompt);
            return Response.json({ ok: true, data });
        }

        if (body.task === "solution") {
            if (!body.category || !body.tip) {
                return Response.json(
                    { ok: false, error: "Category and tip are required." },
                    { status: 400 }
                );
            }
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
            const data = await generateAIJson<GeneratedSolution>(prompt);
            if (!data.solution) {
                throw new Error("AI response did not include a solution.");
            }
            return Response.json({ ok: true, data });
        }

        if (body.task === "draft") {
            if (!body.feedback) {
                return Response.json(
                    { ok: false, error: "Feedback context is required." },
                    { status: 400 }
                );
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
                changesSummary?: string[];
            }>(prompt);
            if (!data.markdown) {
                throw new Error("AI response did not include the rewritten resume.");
            }
            return Response.json({ ok: true, data });
        }

        return Response.json(
            { ok: false, error: "Unsupported AI task." },
            { status: 400 }
        );
    } catch (err) {
        return Response.json(
            { ok: false, error: extractErrorMessage(err) },
            { status: 500 }
        );
    }
}
