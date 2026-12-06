import { type ReactNode, useEffect, useRef, useState } from "react";
import { extractErrorMessage } from "~/lib/utils";

interface ImprovedResumeDraftProps {
  draft?: ImprovedResumeDraft;
  jobTitle?: string;
  originalFeedback?: Feedback;
  originalResumeText?: string;
  queuedNotes?: string;
  onGenerateDraft: (userNotes?: string) => Promise<void>;
  onSaveDraft: (markdown: string) => Promise<void>;
  onRescoreDraft?: (markdown: string) => Promise<void>;
}

const renderInline = (text: string): ReactNode[] => {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-gray-900">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={idx} className="italic text-gray-700">
          {token.slice(1, -1)}
        </em>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-gray-100 px-1 py-0.5 text-xs font-mono text-gray-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return token;
  });
};

const MarkdownPreview = ({ markdown }: { markdown: string }) => {
  const lines = markdown.split(/\r?\n/);
  const elements: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    elements.push(
      <ul
        key={`list-${keyPrefix}`}
        className="list-disc pl-5 space-y-1 text-sm text-gray-700 my-1.5"
      >
        {listItems.map((item, i) => (
          <li key={i} className="leading-relaxed">
            {renderInline(item)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line) {
      flushList(`empty-${index}`);
      return;
    }

    if (line === "---" || line === "***") {
      flushList(`hr-${index}`);
      elements.push(<hr key={`hr-${index}`} className="my-3 border-gray-200" />);
      return;
    }

    if (line.startsWith("# ")) {
      flushList(`h1-${index}`);
      elements.push(
        <h2
          key={`h1-${index}`}
          className="!text-xl sm:!text-2xl !font-bold !text-gray-900 tracking-tight pb-1 border-b border-gray-300"
        >
          {renderInline(line.slice(2))}
        </h2>
      );
      return;
    }

    if (line.startsWith("## ")) {
      flushList(`h2-${index}`);
      elements.push(
        <h3
          key={`h2-${index}`}
          className="text-sm sm:text-base font-bold uppercase tracking-wider text-indigo-900 mt-4 mb-1 border-b border-gray-200 pb-0.5"
        >
          {renderInline(line.slice(3))}
        </h3>
      );
      return;
    }

    if (line.startsWith("### ")) {
      flushList(`h3-${index}`);
      elements.push(
        <h4
          key={`h3-${index}`}
          className="text-sm font-semibold text-gray-900 mt-2.5"
        >
          {renderInline(line.slice(4))}
        </h4>
      );
      return;
    }

    if (line.startsWith("- ") || line.startsWith("* ")) {
      listItems.push(line.slice(2));
      return;
    }

    flushList(`p-${index}`);
    elements.push(
      <p key={`p-${index}`} className="text-sm text-gray-700 leading-relaxed my-1">
        {renderInline(line)}
      </p>
    );
  });

  flushList("end");

  return <div className="flex flex-col">{elements}</div>;
};

const DeltaPill = ({ before, after }: { before: number; after: number }) => {
  const delta = after - before;
  const color =
    delta > 0
      ? "bg-badge-green text-badge-green-text"
      : delta < 0
        ? "bg-badge-red text-badge-red-text"
        : "bg-gray-100 text-gray-700";

  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${color}`}>
      {delta > 0 ? `+${delta}` : delta}
    </span>
  );
};

const ImprovedResumeDraft = ({
  draft,
  jobTitle,
  originalFeedback,
  originalResumeText,
  queuedNotes,
  onGenerateDraft,
  onSaveDraft,
  onRescoreDraft,
}: ImprovedResumeDraftProps) => {
  const [mode, setMode] = useState<"preview" | "compare" | "edit">("preview");
  const [markdownText, setMarkdownText] = useState(draft?.markdown || "");
  const [userNotes, setUserNotes] = useState(queuedNotes || "");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRescoring, setIsRescoring] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const printTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (printTimerRef.current) clearTimeout(printTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setMarkdownText(draft?.markdown || "");
  }, [draft?.markdown]);

  useEffect(() => {
    if (queuedNotes) {
      setUserNotes(queuedNotes);
    }
  }, [queuedNotes]);

  const isDirty = draft ? markdownText !== draft.markdown : false;

  const handleGenerate = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      await onGenerateDraft(userNotes.trim() || undefined);
      setMode("preview");
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSave = async () => {
    if (isSaving || !isDirty) return;
    setIsSaving(true);
    setError(null);
    try {
      await onSaveDraft(markdownText);
      setSavedNotice(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRescore = async () => {
    if (!onRescoreDraft || isRescoring || !markdownText.trim()) return;
    setIsRescoring(true);
    setError(null);
    try {
      if (isDirty) {
        await onSaveDraft(markdownText);
      }
      await onRescoreDraft(markdownText);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsRescoring(false);
    }
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownText);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Failed to copy Markdown to clipboard.");
    }
  };

  const handleDownloadMarkdown = () => {
    const safeTitle = (jobTitle || "resume")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const blob = new Blob([markdownText], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `improved-${safeTitle || "resume"}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    if (mode !== "preview") {
      setMode("preview");
      if (printTimerRef.current) clearTimeout(printTimerRef.current);
      printTimerRef.current = setTimeout(() => window.print(), 100);
      return;
    }
    window.print();
  };

  const draftScore = draft?.draftScore;

  return (
    <div className="flex flex-col gap-5 sm:gap-6 w-full">
      <div className="no-print gradient-border">
        <div className="rounded-2xl bg-white p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h3 className="text-lg sm:text-xl font-bold text-gray-900">
              Full Improved Resume Draft
            </h3>
            <p className="text-sm text-gray-500">
              Generate a complete, ATS-optimized rewrite applying all feedback,
              re-score your edited draft, and export as Markdown or PDF.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <label
              htmlFor="draft-notes"
              className="text-xs font-semibold uppercase tracking-wide text-gray-500"
            >
              Optional Metrics / Applied Fixes to Include
            </label>
            <textarea
              id="draft-notes"
              rows={2}
              value={userNotes}
              onChange={(e) => setUserNotes(e.target.value)}
              placeholder="e.g. Increased checkout conversion by 18%, mentored 3 junior developers, AWS Certified..."
              className="!p-3 !text-sm !rounded-xl border border-gray-200 !shadow-none"
              disabled={isGenerating}
            />
          </div>

          {error && (
            <div className="rounded-xl bg-badge-red text-badge-red-text px-3 py-2 text-sm font-medium">
              Error: {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerate}
              className="primary-button !w-full sm:!w-fit px-6 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {isGenerating
                ? "Generating Improved Resume..."
                : draft
                  ? "Regenerate Improved Draft"
                  : "Generate Improved Resume Draft"}
            </button>

            {draft && onRescoreDraft && (
              <button
                type="button"
                disabled={isRescoring || isGenerating}
                onClick={handleRescore}
                className="px-5 py-2.5 rounded-full text-sm font-semibold bg-indigo-50 text-[#4957eb] hover:bg-indigo-100 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isRescoring
                  ? "Scoring Draft..."
                  : draftScore
                    ? "Re-Score Updated Draft"
                    : "Score This Draft (Before vs. After)"}
              </button>
            )}

            {draft?.generatedAt && (
              <span className="text-xs text-gray-400">
                Last generated: {new Date(draft.generatedAt).toLocaleString()}
              </span>
            )}
          </div>
        </div>
      </div>

      {draft && (
        <>
          {draftScore && originalFeedback && (
            <div className="no-print rounded-2xl bg-white border border-indigo-100 shadow-sm p-4 sm:p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm sm:text-base font-bold text-gray-900">
                    Before vs. After Resume Score
                  </p>
                  <p className="text-xs text-gray-500">
                    Scored on {new Date(draftScore.scoredAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-base sm:text-lg font-bold">
                  <span className="text-gray-400">
                    {originalFeedback.overallScore}
                  </span>
                  <span className="text-gray-400">→</span>
                  <span className="text-[#4957eb]">
                    {draftScore.overallScore}/100
                  </span>
                  <DeltaPill
                    before={originalFeedback.overallScore}
                    after={draftScore.overallScore}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  {
                    label: "ATS",
                    before: originalFeedback.ATS?.score || 0,
                    after: draftScore.ATS,
                  },
                  {
                    label: "Tone",
                    before: originalFeedback.toneAndStyle?.score || 0,
                    after: draftScore.toneAndStyle,
                  },
                  {
                    label: "Content",
                    before: originalFeedback.content?.score || 0,
                    after: draftScore.content,
                  },
                  {
                    label: "Structure",
                    before: originalFeedback.structure?.score || 0,
                    after: draftScore.structure,
                  },
                  {
                    label: "Skills",
                    before: originalFeedback.skills?.score || 0,
                    after: draftScore.skills,
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-xl bg-gray-50 p-2.5 flex flex-col gap-1"
                  >
                    <span className="text-xs text-gray-500 font-medium">
                      {metric.label}
                    </span>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs sm:text-sm font-bold text-gray-900">
                        {metric.before} → {metric.after}
                      </span>
                      <DeltaPill before={metric.before} after={metric.after} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {draft.changesSummary && draft.changesSummary.length > 0 && (
            <div className="no-print rounded-2xl bg-badge-green/45 border border-emerald-200 p-4 sm:p-5 flex flex-col gap-2">
              <p className="text-sm font-semibold text-badge-green-text">
                Key Upgrades Applied
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-gray-800">
                {draft.changesSummary.map((change, idx) => (
                  <li key={idx}>{change}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl shadow-sm border border-gray-200 p-3">
            <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-full">
              <button
                type="button"
                onClick={() => setMode("preview")}
                className={`px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "preview"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                Preview
              </button>
              <button
                type="button"
                onClick={() => setMode("compare")}
                className={`px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "compare"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                Compare Original
              </button>
              <button
                type="button"
                onClick={() => setMode("edit")}
                className={`px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "edit"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                Edit Markdown
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="primary-button !w-fit !px-3.5 !py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {isSaving ? "Saving..." : "Save Changes"}
                </button>
              )}
              {savedNotice && (
                <span className="text-xs font-medium text-green-700">
                  Saved!
                </span>
              )}
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="px-3 py-1.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
              >
                {copied ? "Copied!" : "Copy Markdown"}
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="px-3 py-1.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
              >
                Download .md
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-gray-900 text-white hover:bg-black cursor-pointer"
              >
                Export PDF / Print
              </button>
            </div>
          </div>

          <div className="resume-print-sheet rounded-2xl bg-white shadow-md border border-gray-200 p-5 sm:p-8">
            {mode === "preview" ? (
              <MarkdownPreview markdown={markdownText} />
            ) : mode === "compare" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Original Extracted Text
                  </span>
                  <pre className="rounded-xl bg-gray-50 border border-gray-200 p-4 text-xs text-gray-600 whitespace-pre-wrap break-words font-sans leading-relaxed max-h-[600px] overflow-y-auto">
                    {originalResumeText || "Original extracted text unavailable."}
                  </pre>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#4957eb]">
                    Improved Draft
                  </span>
                  <div className="rounded-xl border border-indigo-100 p-4 max-h-[600px] overflow-y-auto">
                    <MarkdownPreview markdown={markdownText} />
                  </div>
                </div>
              </div>
            ) : (
              <textarea
                aria-label="Edit improved resume markdown"
                rows={24}
                value={markdownText}
                onChange={(e) => setMarkdownText(e.target.value)}
                className="!p-4 !text-xs sm:!text-sm font-mono !rounded-xl border border-gray-200 !shadow-none leading-relaxed"
              />
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default ImprovedResumeDraft;
