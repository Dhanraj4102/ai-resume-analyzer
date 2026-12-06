import { useEffect, useRef, useState } from "react";
import { extractErrorMessage } from "~/lib/utils";

interface SolutionBoxProps {
  originalSnippet?: string;
  solution?: string;
  missingKeywords?: string[];
  onGenerateSolution?: (userContext?: string) => Promise<void>;
  onApplyToDraft?: (
    solution: string,
    originalSnippet?: string
  ) => Promise<void> | void;
}

const SolutionBox = ({
  originalSnippet,
  solution,
  missingKeywords,
  onGenerateSolution,
  onApplyToDraft,
}: SolutionBoxProps) => {
  const [copied, setCopied] = useState(false);
  const [applied, setApplied] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [userContext, setUserContext] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (!solution) return;
    try {
      await navigator.clipboard.writeText(solution);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Failed to copy to clipboard.");
    }
  };

  const handleApply = async () => {
    if (!solution || !onApplyToDraft || isApplying) return;
    setIsApplying(true);
    setError(null);
    try {
      await onApplyToDraft(solution, originalSnippet);
      setApplied(true);
      if (appliedTimerRef.current) clearTimeout(appliedTimerRef.current);
      appliedTimerRef.current = setTimeout(() => setApplied(false), 2500);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsApplying(false);
    }
  };

  const handleGenerate = async (context?: string) => {
    if (!onGenerateSolution || isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      await onGenerateSolution(context?.trim() || undefined);
      setShowCustomize(false);
      setUserContext("");
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="mt-2 flex flex-col gap-3 rounded-2xl bg-white/95 border border-light-blue-200 shadow-sm p-3.5 sm:p-4 text-sm text-gray-700">
      {originalSnippet && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Current in resume
          </span>
          <p className="rounded-xl bg-badge-red/60 border border-red-100 px-3 py-2 text-xs sm:text-sm text-badge-red-text italic break-words">
            &ldquo;{originalSnippet}&rdquo;
          </p>
        </div>
      )}

      {solution && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-badge-green-text">
              Suggested Solution
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onApplyToDraft && (
                <button
                  type="button"
                  disabled={isApplying}
                  onClick={handleApply}
                  className="text-xs font-medium px-3 py-1 rounded-full bg-indigo-50 text-[#4957eb] hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {applied ? "Applied ✓" : isApplying ? "Applying..." : "Apply to Draft"}
                </button>
              )}
              <button
                type="button"
                onClick={handleCopy}
                className="text-xs font-medium px-3 py-1 rounded-full bg-badge-green text-badge-green-text hover:opacity-90 transition-opacity cursor-pointer"
              >
                {copied ? "Copied!" : "Copy Fix"}
              </button>
            </div>
          </div>
          <p className="rounded-xl bg-badge-green/45 border border-emerald-200 px-3 py-2.5 text-xs sm:text-sm text-gray-800 whitespace-pre-line leading-relaxed break-words">
            {solution}
          </p>
        </div>
      )}

      {missingKeywords && missingKeywords.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Keywords to Add
          </span>
          <div className="flex flex-wrap gap-1.5">
            {missingKeywords.map((keyword, idx) => (
              <span
                key={`${keyword}-${idx}`}
                className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200"
              >
                + {keyword}
              </span>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="text-xs font-medium text-red-600">Error: {error}</p>
      )}

      {onGenerateSolution && (
        <div className="flex flex-col gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {!solution ? (
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleGenerate()}
                className="primary-button !w-fit !px-4 !py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                {isGenerating ? "Generating Solution..." : "Generate AI Solution"}
              </button>
            ) : (
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setShowCustomize((prev) => !prev)}
                className="text-xs font-medium px-3.5 py-1.5 rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {showCustomize ? "Cancel" : "Tailor Fix with Your Metrics"}
              </button>
            )}
          </div>

          {showCustomize && (
            <div className="flex flex-col gap-2">
              <input
                type="text"
                value={userContext}
                onChange={(e) => setUserContext(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleGenerate(userContext);
                  }
                }}
                placeholder="Add your real details (e.g. 'Led 4 engineers, cut API latency by 35%')"
                className="!p-2.5 !text-xs sm:!text-sm !rounded-xl border border-gray-200 !shadow-none"
                disabled={isGenerating}
              />
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleGenerate(userContext)}
                className="primary-button !w-fit !px-4 !py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                {isGenerating ? "Regenerating..." : "Regenerate Solution"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SolutionBox;
