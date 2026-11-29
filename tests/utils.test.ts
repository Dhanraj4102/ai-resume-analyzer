import { describe, expect, it } from "vitest";
import {
  extractErrorMessage,
  formatSize,
  parseAIJsonResponse,
} from "~/lib/utils";

describe("utils", () => {
  it("formats file byte sizes cleanly", () => {
    expect(formatSize(0)).toBe("0 Bytes");
    expect(formatSize(1024)).toBe("1 KB");
    expect(formatSize(1024 * 1024)).toBe("1 MB");
  });

  it("parses raw and fenced AI JSON responses", () => {
    expect(parseAIJsonResponse<{ score: number }>('{"score": 88}')).toEqual({
      score: 88,
    });

    const fenced = 'Here is the result:\n```json\n{"score": 92, "ok": true}\n```\nThanks!';
    expect(
      parseAIJsonResponse<{ score: number; ok: boolean }>(fenced)
    ).toEqual({ score: 92, ok: true });
  });

  it("extracts readable messages from diverse error shapes", () => {
    expect(extractErrorMessage(new Error("Network down"))).toBe("Network down");
    expect(extractErrorMessage("Plain error")).toBe("Plain error");
    expect(
      extractErrorMessage({ error: { message: "Nested provider failure" } })
    ).toBe("Nested provider failure");
    expect(extractErrorMessage({ message: "Top-level message" })).toBe(
      "Top-level message"
    );
    expect(extractErrorMessage(null)).toBe("An unexpected error occurred.");
  });
});
