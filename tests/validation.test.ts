import { describe, expect, it } from "vitest";
import {
  clampScore,
  getScoreTier,
  normalizeFeedback,
  normalizeImprovedDraft,
  normalizeSolution,
  PayloadValidationError,
  validateAIRequestBody,
} from "~/lib/validation";

describe("validation", () => {
  it("clamps scores and maps consistent tiers", () => {
    expect(clampScore(120)).toBe(100);
    expect(clampScore(-10)).toBe(0);
    expect(clampScore("70.4")).toBe(70);
    expect(clampScore("not-a-number", 42)).toBe(42);

    expect(getScoreTier(70)).toBe("strong");
    expect(getScoreTier(69)).toBe("good");
    expect(getScoreTier(50)).toBe("good");
    expect(getScoreTier(49)).toBe("needs-work");
  });

  it("normalizes partial AI feedback and clamps out-of-range scores", () => {
    const normalized = normalizeFeedback({
      ATS: {
        score: 105,
        tips: [
          { type: "improve", tip: "Add Docker", missingKeywords: ["Docker", ""] },
          { type: "good", tip: "" },
        ],
      },
      toneAndStyle: {
        score: 80,
        tips: [{ type: "good", tip: "Clear tone" }],
      },
    });

    expect(normalized.ATS.score).toBe(100);
    expect(normalized.ATS.tips).toEqual([
      { type: "improve", tip: "Add Docker", missingKeywords: ["Docker"] },
    ]);
    expect(normalized.toneAndStyle.score).toBe(80);
    expect(normalized.toneAndStyle.tips[0].explanation).toBeTruthy();
    expect(normalized.content).toEqual({ score: 0, tips: [] });
    expect(normalized.overallScore).toBe(Math.round((100 + 80 + 0 + 0 + 0) / 5));
  });

  it("rejects completely invalid feedback objects", () => {
    expect(() => normalizeFeedback({ foo: "bar" })).toThrow();
    expect(() => normalizeFeedback(null)).toThrow();
  });

  it("normalizes solution and improved draft payloads", () => {
    expect(
      normalizeSolution({
        originalSnippet: " Worked on API ",
        solution: " Architected REST API ",
        missingKeywords: ["TypeScript"],
      })
    ).toEqual({
      originalSnippet: "Worked on API",
      solution: "Architected REST API",
      missingKeywords: ["TypeScript"],
    });

    expect(() => normalizeSolution({ solution: "   " })).toThrow();

    expect(
      normalizeImprovedDraft({
        markdown: "# Jane Doe",
        changesSummary: ["Added metrics", 123 as unknown as string],
      })
    ).toEqual({
      markdown: "# Jane Doe",
      changesSummary: ["Added metrics"],
    });
  });

  it("validates AI request payloads strictly", () => {
    expect(() => validateAIRequestBody({})).toThrow(PayloadValidationError);
    expect(() =>
      validateAIRequestBody({ task: "feedback", resumeText: "   " })
    ).toThrow("Extracted resume text is required.");
    expect(() =>
      validateAIRequestBody({ task: "solution", resumeText: "abc" })
    ).toThrow("Category and tip are required.");

    const valid = validateAIRequestBody({
      task: "feedback",
      resumeText: "Jane Doe Resume",
      jobTitle: "Engineer",
    });
    expect(valid.task).toBe("feedback");
  });
});
