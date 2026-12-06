export const DEFAULT_AI_MODELS = {
    gemini: "gemini-3.5-flash-lite",
    groq: "llama-3.3-70b-versatile",
    ollama: "qwen2.5:7b",
} as const;

const MAX_RESUME_CHARS = 14000;
const MAX_JOB_DESC_CHARS = 4000;

export function trimText(text: string, maxChars: number): string {
    const clean = (text || "").trim();
    if (clean.length <= maxChars) return clean;
    return `${clean.slice(0, maxChars)}\n...[truncated for speed]`;
}

export const AIResponseFormat = `
      interface Feedback {
      overallScore: number; //max 100
      ATS: {
        score: number; //rate based on ATS suitability
        tips: {
          type: "good" | "improve";
          tip: string; //give 2-3 high-impact tips
          solution?: string; //REQUIRED when type is "improve": concise step-by-step fix or ready-to-paste wording
          missingKeywords?: string[]; //OPTIONAL when type is "improve": exact keywords/skills from the job description missing from the resume
        }[];
      };
      toneAndStyle: {
        score: number; //max 100
        tips: {
          type: "good" | "improve";
          tip: string; //short title
          explanation: string; //concise 1-2 sentence explanation
          originalSnippet?: string; //REQUIRED when type is "improve": quote weak line/phrase or state what is missing
          solution?: string; //REQUIRED when type is "improve": ready-to-use rewritten bullet/summary tailored to this resume
        }[]; //give 2-3 tips
      };
      content: {
        score: number; //max 100
        tips: {
          type: "good" | "improve";
          tip: string; //short title
          explanation: string; //concise 1-2 sentence explanation
          originalSnippet?: string; //REQUIRED when type is "improve": quote weak line/phrase or state what is missing
          solution?: string; //REQUIRED when type is "improve": ready-to-use rewritten bullet or concrete addition
        }[]; //give 2-3 tips
      };
      structure: {
        score: number; //max 100
        tips: {
          type: "good" | "improve";
          tip: string; //short title
          explanation: string; //concise 1-2 sentence explanation
          originalSnippet?: string; //REQUIRED when type is "improve": quote/describe problematic layout or section
          solution?: string; //REQUIRED when type is "improve": concrete structural fix or reorganized section template
        }[]; //give 2-3 tips
      };
      skills: {
        score: number; //max 100
        tips: {
          type: "good" | "improve";
          tip: string; //short title
          explanation: string; //concise 1-2 sentence explanation
          originalSnippet?: string; //REQUIRED when type is "improve": quote current skills section or state what is missing
          solution?: string; //REQUIRED when type is "improve": ready-to-paste updated skills grouping tailored to the target role
        }[]; //give 2-3 tips
      };
    }`;

export const prepareInstructions = ({
    resumeText,
    jobTitle,
    jobDescription,
}: {
    resumeText: string;
    jobTitle: string;
    jobDescription: string;
}) =>
    `You are an expert in ATS (Applicant Tracking System) and resume analysis.
  Analyze and rate the resume below honestly and concisely.
  For EVERY tip where type is "improve", provide a concrete, actionable solution (not generic advice):
  - Quote the weak text/section from the resume in "originalSnippet" (or note what is missing).
  - Provide a ready-to-paste rewrite or concrete step-by-step fix in "solution" (use placeholders like [X%] only when metrics are unknown).
  - For ATS "improve" tips, include "missingKeywords" if keywords from the job description are missing.
  Keep explanations and tips crisp so the feedback is easy to scan.
  The job title is: ${jobTitle || "Not specified"}
  The job description is: ${trimText(jobDescription, MAX_JOB_DESC_CHARS) || "Not specified"}

  Resume Content:
  """
  ${trimText(resumeText, MAX_RESUME_CHARS)}
  """

  Provide the feedback using the following format: ${AIResponseFormat}
  Return ONLY a valid JSON object without markdown fences or extra text.`;

export const prepareSolutionInstructions = ({
    resumeText,
    category,
    tip,
    explanation,
    originalSnippet,
    jobTitle,
    jobDescription,
    userContext,
}: {
    resumeText: string;
    category: string;
    tip: string;
    explanation?: string;
    originalSnippet?: string;
    jobTitle?: string;
    jobDescription?: string;
    userContext?: string;
}) =>
    `You are an expert resume writer and ATS optimization specialist.
  Based on the candidate's resume below, generate a specific, ready-to-use solution for the following issue:
  - Category: ${category}
  - Issue: ${tip}
  ${explanation ? `- Details: ${explanation}` : ""}
  ${originalSnippet ? `- Current snippet: ${originalSnippet}` : ""}
  - Target Job Title: ${jobTitle || "Not specified"}
  - Target Job Description: ${trimText(jobDescription || "", MAX_JOB_DESC_CHARS) || "Not specified"}
  ${userContext ? `- Additional context/metrics provided by the candidate: ${userContext}` : ""}

  Resume Content:
  """
  ${trimText(resumeText, MAX_RESUME_CHARS)}
  """

  Requirements:
  1. Quote the exact relevant line/section from the resume in "originalSnippet" (or describe what is missing).
  2. Write a polished, copy-pasteable replacement or step-by-step fix in "solution" incorporating the candidate's context if provided, without fabricating experience they don't have.
  3. If this is an ATS issue and specific keywords from the job description should be added, list them in "missingKeywords".

  Return ONLY a valid JSON object matching this interface, with no backticks or extra text:
  {
    "originalSnippet": "string (optional)",
    "solution": "string",
    "missingKeywords": ["string"] (optional)
  }`;

export const prepareImprovedResumeInstructions = ({
    resumeText,
    jobTitle,
    jobDescription,
    feedback,
    userNotes,
}: {
    resumeText: string;
    jobTitle?: string;
    jobDescription?: string;
    feedback: Feedback;
    userNotes?: string;
}) => {
    const collectIssues = () => {
        const lines: string[] = [];
        for (const tip of feedback.ATS?.tips || []) {
            if (tip.type === "improve") {
                lines.push(
                    `- [ATS] ${tip.tip}${tip.solution ? ` | Fix: ${tip.solution}` : ""}${
                        tip.missingKeywords?.length
                            ? ` | Missing keywords: ${tip.missingKeywords.join(", ")}`
                            : ""
                    }`
                );
            }
        }
        const categories: FeedbackCategoryKey[] = [
            "toneAndStyle",
            "content",
            "structure",
            "skills",
        ];
        for (const cat of categories) {
            for (const tip of feedback[cat]?.tips || []) {
                if (tip.type === "improve") {
                    lines.push(
                        `- [${cat}] ${tip.tip}: ${tip.explanation}${
                            tip.solution ? ` | Fix: ${tip.solution}` : ""
                        }`
                    );
                }
            }
        }
        return lines.join("\n");
    };

    return `You are an executive resume writer and ATS optimization expert.
  Rewrite the resume below into a complete, polished, ATS-friendly resume in clean Markdown, applying ALL the identified improvements.

  Target Role: ${jobTitle || "Not specified"}
  Target Job Description: ${trimText(jobDescription || "", MAX_JOB_DESC_CHARS) || "Not specified"}
  ${userNotes ? `Candidate's Additional Notes / Metrics: ${userNotes}` : ""}

  Original Resume Content:
  """
  ${trimText(resumeText, MAX_RESUME_CHARS)}
  """

  Improvements & Fixes to Apply:
  ${collectIssues() || "Optimize clarity, ATS keywords, structure, and impact."}

  Formatting & Accuracy Rules:
  1. Preserve the candidate's real name, contact info, companies, roles, dates, and education from the resume. NEVER invent jobs, degrees, or employers.
  2. Use placeholders like [X%] only where metrics are missing and not provided by the candidate.
  3. Format cleanly using standard Markdown:
     - "# Full Name" at the top, followed by contact line (email | phone | location | links)
     - "## Professional Summary"
     - "## Skills" (grouped logically)
     - "## Experience" with "### Role — Company (Dates)" and strong "- " bullet points
     - "## Projects" (if present in resume)
     - "## Education"
  4. Provide a concise 4-6 item "changesSummary" array summarizing the key upgrades made.

  Return ONLY a valid JSON object with no markdown fences or extra commentary:
  {
    "markdown": "string (complete Markdown resume)",
    "changesSummary": ["string"]
  }`;
};
