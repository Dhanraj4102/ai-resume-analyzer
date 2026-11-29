import { describe, expect, it } from "vitest";
import {
  prepareImprovedResumeInstructions,
  prepareInstructions,
  prepareSolutionInstructions,
  trimText,
} from "../constants";

describe("constants prompt builders", () => {
  it("truncates oversized text cleanly", () => {
    const longText = "a".repeat(200);
    const trimmed = trimText(longText, 50);
    expect(trimmed.length).toBeLessThan(80);
    expect(trimmed).toContain("[truncated for speed]");
  });

  it("includes job details and resume content in feedback prompt", () => {
    const prompt = prepareInstructions({
      resumeText: "Built React apps",
      jobTitle: "Frontend Engineer",
      jobDescription: "TypeScript and React required",
    });
    expect(prompt).toContain("Frontend Engineer");
    expect(prompt).toContain("TypeScript and React required");
    expect(prompt).toContain("Built React apps");
  });

  it("includes user context in solution prompt", () => {
    const prompt = prepareSolutionInstructions({
      resumeText: "Software Developer",
      category: "Content",
      tip: "Add metrics",
      userContext: "Reduced latency by 40%",
    });
    expect(prompt).toContain("Reduced latency by 40%");
    expect(prompt).toContain("Add metrics");
  });

  it("collects improve items in improved resume prompt", () => {
    const feedback: Feedback = {
      overallScore: 60,
      ATS: {
        score: 55,
        tips: [
          {
            type: "improve",
            tip: "Missing Docker",
            missingKeywords: ["Docker"],
          },
        ],
      },
      toneAndStyle: { score: 70, tips: [] },
      content: {
        score: 50,
        tips: [
          {
            type: "improve",
            tip: "Weak verbs",
            explanation: "Use action verbs",
            solution: "Architected microservice",
          },
        ],
      },
      structure: { score: 80, tips: [] },
      skills: { score: 65, tips: [] },
    };

    const prompt = prepareImprovedResumeInstructions({
      resumeText: "Jane Doe Resume",
      jobTitle: "Backend Engineer",
      feedback,
    });
    expect(prompt).toContain("Missing Docker");
    expect(prompt).toContain("Weak verbs");
    expect(prompt).toContain("Architected microservice");
  });
});
