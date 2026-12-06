import { Form, Link, useLoaderData, useParams } from "react-router";
import { useEffect, useRef, useState } from "react";
import type { Route } from "./+types/resume";
import Details from "~/components/Details";
import Summary from "~/components/Summary";
import ATS from "~/components/ATS";
import ImprovedResumeDraft from "~/components/ImprovedResumeDraft";
import { requireSessionUser } from "~/lib/auth.server";
import { extractTextFromPdf } from "~/lib/pdf2img";
import {
  getFileBlob,
  getResumeRecord,
  updateResumeRecord,
} from "~/lib/storage";
import { callAIService } from "~/lib/aiClient";
import { normalizeFeedback } from "~/lib/validation";

export const meta = () => [
  { title: "Resumind | Review" },
  { name: "description", content: "Detailed review of your resume" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireSessionUser(request);
  return { user };
}

const CATEGORY_LABELS: Record<FeedbackCategoryKey, string> = {
  toneAndStyle: "Tone & Style",
  content: "Content",
  structure: "Structure",
  skills: "Skills",
};

const Resume = () => {
  const { user } = useLoaderData<typeof loader>();
  const { id } = useParams();
  const [imageUrl, setImageUrl] = useState("");
  const [resumeUrl, setResumeUrl] = useState("");
  const [resumeData, setResumeData] = useState<Resume | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"review" | "draft">("review");
  const [queuedNotes, setQueuedNotes] = useState("");
  const [applyNotice, setApplyNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showTimedApplyNotice = (message: string) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    setApplyNotice(message);
    noticeTimerRef.current = setTimeout(() => {
      setApplyNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!id) return;

    let isActive = true;
    let currentResumeUrl = "";
    let currentImageUrl = "";

    const loadResume = async () => {
      try {
        setLoadError(null);
        const data = await getResumeRecord(id, user.id);

        if (!data) {
          if (isActive) setLoadError("Resume not found.");
          return;
        }

        let normalizedFeedback: Feedback;
        try {
          normalizedFeedback = normalizeFeedback(data.feedback);
        } catch {
          if (isActive) {
            setLoadError("Resume analysis data is incomplete or corrupted.");
          }
          return;
        }

        if (isActive) {
          setResumeData({
            ...data,
            feedback: normalizedFeedback,
          });
        }

        const [resumeBlob, imageBlob] = await Promise.all([
          getFileBlob(data.resumePath, user.id),
          getFileBlob(data.imagePath, user.id),
        ]);

        if (resumeBlob && isActive) {
          const pdfBlob = new Blob([resumeBlob], { type: "application/pdf" });
          currentResumeUrl = URL.createObjectURL(pdfBlob);
          setResumeUrl(currentResumeUrl);
        }

        if (imageBlob && isActive) {
          currentImageUrl = URL.createObjectURL(imageBlob);
          setImageUrl(currentImageUrl);
        }
      } catch (err) {
        if (isActive) {
          setLoadError(
            err instanceof Error ? err.message : "Failed to load resume review."
          );
        }
      }
    };

    loadResume();

    return () => {
      isActive = false;
      if (currentResumeUrl) URL.revokeObjectURL(currentResumeUrl);
      if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
    };
  }, [id, user.id]);

  const mutateResume = async (
    resumeId: string,
    updater: (current: Resume) => Resume
  ): Promise<Resume> => {
    const updated = await updateResumeRecord(resumeId, user.id, updater);
    setResumeData(updated);
    return updated;
  };

  const ensureResumeText = async (current: Resume): Promise<string> => {
    if (current.resumeText) return current.resumeText;
    const pdfBlob = await getFileBlob(current.resumePath, user.id);
    if (!pdfBlob) {
      throw new Error("Resume text and PDF file are unavailable.");
    }
    const extracted = await extractTextFromPdf(pdfBlob);
    await mutateResume(current.id, (latest) => ({
      ...latest,
      resumeText: extracted,
    }));
    return extracted;
  };

  const handleGenerateATSSolution = async (
    tipIndex: number,
    userContext?: string
  ) => {
    if (!resumeData) return;
    const targetTip = resumeData.feedback.ATS.tips[tipIndex];
    if (!targetTip) return;

    const resumeId = resumeData.id;
    const resumeText = await ensureResumeText(resumeData);
    const generated = await callAIService<GeneratedSolution>(
      {
        task: "solution",
        resumeText,
        category: "ATS Compatibility",
        tip: targetTip.tip,
        jobTitle: resumeData.jobTitle,
        jobDescription: resumeData.jobDescription,
        userContext,
      },
      user.id
    );

    await mutateResume(resumeId, (latest) => {
      const updatedTips = latest.feedback.ATS.tips.map((item, idx) =>
        idx === tipIndex
          ? {
              ...item,
              solution: generated.solution,
              missingKeywords:
                generated.missingKeywords ?? item.missingKeywords,
            }
          : item
      );
      return {
        ...latest,
        resumeText,
        feedback: {
          ...latest.feedback,
          ATS: {
            ...latest.feedback.ATS,
            tips: updatedTips,
          },
        },
      };
    });
  };

  const handleGenerateCategorySolution = async (
    category: FeedbackCategoryKey,
    tipIndex: number,
    userContext?: string
  ) => {
    if (!resumeData) return;
    const targetCategory = resumeData.feedback[category];
    const targetTip = targetCategory.tips[tipIndex];
    if (!targetTip) return;

    const resumeId = resumeData.id;
    const resumeText = await ensureResumeText(resumeData);
    const generated = await callAIService<GeneratedSolution>(
      {
        task: "solution",
        resumeText,
        category: CATEGORY_LABELS[category],
        tip: targetTip.tip,
        explanation: targetTip.explanation,
        originalSnippet: targetTip.originalSnippet,
        jobTitle: resumeData.jobTitle,
        jobDescription: resumeData.jobDescription,
        userContext,
      },
      user.id
    );

    await mutateResume(resumeId, (latest) => {
      const latestCategory = latest.feedback[category];
      const updatedTips = latestCategory.tips.map((item, idx) =>
        idx === tipIndex
          ? {
              ...item,
              originalSnippet:
                generated.originalSnippet ?? item.originalSnippet,
              solution: generated.solution,
            }
          : item
      );
      return {
        ...latest,
        resumeText,
        feedback: {
          ...latest.feedback,
          [category]: {
            ...latestCategory,
            tips: updatedTips,
          },
        },
      };
    });
  };

  const handleApplyToDraft = async (
    solution: string,
    originalSnippet?: string
  ) => {
    if (!resumeData) return;

    if (resumeData.improvedDraft) {
      let replaced = false;
      await mutateResume(resumeData.id, (latest) => {
        if (!latest.improvedDraft) return latest;
        let updatedMarkdown = latest.improvedDraft.markdown;
        const cleanSnippet = originalSnippet?.trim();
        replaced = false;

        if (cleanSnippet && cleanSnippet.length > 4) {
          const idx = updatedMarkdown
            .toLowerCase()
            .indexOf(cleanSnippet.toLowerCase());
          if (idx !== -1) {
            updatedMarkdown =
              updatedMarkdown.slice(0, idx) +
              solution +
              updatedMarkdown.slice(idx + cleanSnippet.length);
            replaced = true;
          }
        }

        if (!replaced) {
          const heading = "## Applied Improvements";
          if (updatedMarkdown.includes(heading)) {
            updatedMarkdown = `${updatedMarkdown.trimEnd()}\n- ${solution}\n`;
          } else {
            updatedMarkdown = `${updatedMarkdown.trimEnd()}\n\n${heading}\n- ${solution}\n`;
          }
        }

        return {
          ...latest,
          improvedDraft: {
            ...latest.improvedDraft,
            markdown: updatedMarkdown,
          },
        };
      });
      showTimedApplyNotice(
        replaced
          ? "Fix replaced the matching snippet in your Improved Draft."
          : "Fix added under Applied Improvements in your Improved Draft."
      );
      return;
    }

    setQueuedNotes((prev) =>
      prev ? `${prev}\n- ${solution}` : `- ${solution}`
    );
    showTimedApplyNotice(
      "Fix queued for your Improved Draft — open the Improved Draft tab to generate."
    );
  };

  const handleGenerateImprovedDraft = async (userNotes?: string) => {
    if (!resumeData) {
      throw new Error("Resume data is not loaded.");
    }

    const resumeId = resumeData.id;
    const resumeText = await ensureResumeText(resumeData);
    const generated = await callAIService<{
      markdown: string;
      changesSummary?: string[];
    }>(
      {
        task: "draft",
        resumeText,
        jobTitle: resumeData.jobTitle,
        jobDescription: resumeData.jobDescription,
        feedback: resumeData.feedback,
        userNotes,
      },
      user.id
    );

    await mutateResume(resumeId, (latest) => ({
      ...latest,
      resumeText,
      improvedDraft: {
        markdown: generated.markdown,
        changesSummary: generated.changesSummary || [],
        generatedAt: new Date().toISOString(),
      },
    }));
    setQueuedNotes("");
  };

  const handleSaveImprovedDraft = async (markdown: string) => {
    if (!resumeData || !resumeData.improvedDraft) return;

    await mutateResume(resumeData.id, (latest) =>
      latest.improvedDraft
        ? {
            ...latest,
            improvedDraft: {
              ...latest.improvedDraft,
              markdown,
            },
          }
        : latest
    );
  };

  const handleRescoreDraft = async (markdown: string) => {
    if (!resumeData || !resumeData.improvedDraft) return;

    const resumeId = resumeData.id;
    const rescored = await callAIService<Feedback>(
      {
        task: "feedback",
        resumeText: markdown,
        jobTitle: resumeData.jobTitle,
        jobDescription: resumeData.jobDescription,
      },
      user.id
    );

    const draftScore: DraftScoreSnapshot = {
      overallScore: rescored.overallScore || 0,
      ATS: rescored.ATS?.score || 0,
      toneAndStyle: rescored.toneAndStyle?.score || 0,
      content: rescored.content?.score || 0,
      structure: rescored.structure?.score || 0,
      skills: rescored.skills?.score || 0,
      scoredAt: new Date().toISOString(),
    };

    await mutateResume(resumeId, (latest) =>
      latest.improvedDraft
        ? {
            ...latest,
            improvedDraft: {
              ...latest.improvedDraft,
              markdown,
              draftScore,
            },
          }
        : latest
    );
  };

  const feedback = resumeData?.feedback ?? null;

  return (
    <main className="!pt-0 bg-gray-50/40">
      <nav className="resume-nav no-print">
        <Link to="/" prefetch="intent" className="back-button">
          <img src="/icons/back.svg" alt="Back" className="w-2.5 h-2.5" />
          <span className="text-xs sm:text-sm font-semibold">
            Back to Homepage
          </span>
        </Link>

        {(resumeData?.companyName || resumeData?.jobTitle) && (
          <div className="hidden md:flex items-center gap-2 text-sm text-gray-600 truncate max-w-md">
            {resumeData.companyName && (
              <span className="font-semibold text-gray-900">
                {resumeData.companyName}
              </span>
            )}
            {resumeData.companyName && resumeData.jobTitle && <span>·</span>}
            {resumeData.jobTitle && (
              <span className="truncate">{resumeData.jobTitle}</span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Link
            to="/upload"
            prefetch="intent"
            className="primary-button !w-fit text-xs sm:text-sm !px-3.5 sm:!px-4 !py-2 whitespace-nowrap"
          >
            Analyze Another
          </Link>
          <Form
            method="post"
            action="/auth"
            className="!w-fit !flex-row !items-center !gap-0"
          >
            <input type="hidden" name="intent" value="logout" />
            <button
              type="submit"
              className="text-xs sm:text-sm font-medium text-gray-600 hover:text-red-600 hover:bg-red-50 px-2.5 sm:px-3 py-2 rounded-full transition-colors cursor-pointer whitespace-nowrap"
            >
              Logout
            </button>
          </Form>
        </div>
      </nav>

      <div className="flex flex-row w-full max-lg:flex-col-reverse">
        <section className="no-print feedback-section bg-[url('/images/bg-small.svg')] bg-cover lg:h-screen lg:sticky lg:top-0 items-center justify-center">
          {imageUrl && resumeUrl ? (
            <div className="animate-in fade-in duration-300 gradient-border w-fit max-w-full lg:h-[88%]">
              <a
                href={resumeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block h-full"
                title="Open full PDF in new tab"
              >
                <img
                  src={imageUrl}
                  alt="Resume preview"
                  decoding="async"
                  className="w-full h-full max-h-[65vh] lg:max-h-full object-contain rounded-xl bg-white"
                />
              </a>
            </div>
          ) : !loadError ? (
            <div className="gradient-border w-full max-w-md h-[320px] lg:h-[82%] animate-pulse">
              <div className="w-full h-full rounded-xl bg-white/80" />
            </div>
          ) : null}
        </section>

        <section className="feedback-section print-full-width">
          <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div>
              <h2 className="text-2xl sm:text-4xl !text-black font-bold">
                Resume Review
              </h2>
              {(resumeData?.companyName || resumeData?.jobTitle) && (
                <p className="md:hidden text-xs text-gray-500 mt-0.5">
                  {[resumeData.companyName, resumeData.jobTitle]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>

            {feedback && (
              <div className="flex items-center gap-1 bg-white border border-gray-200 shadow-sm p-1 rounded-full w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab("review")}
                  className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    activeTab === "review"
                      ? "primary-gradient text-white shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  Review & Solutions
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("draft")}
                  className={`flex-1 sm:flex-none px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    activeTab === "draft"
                      ? "primary-gradient text-white shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  Improved Draft
                </button>
              </div>
            )}
          </div>

          {applyNotice && (
            <div className="no-print rounded-xl bg-indigo-50 border border-indigo-200 text-[#4957eb] px-4 py-2.5 text-xs sm:text-sm font-medium flex items-center justify-between gap-2">
              <span>{applyNotice}</span>
              <button
                type="button"
                onClick={() => setActiveTab("draft")}
                className="underline font-semibold shrink-0 cursor-pointer"
              >
                Open Draft
              </button>
            </div>
          )}

          {loadError ? (
            <div className="no-print rounded-2xl bg-badge-red text-badge-red-text p-4 font-medium text-sm sm:text-base">
              {loadError}
            </div>
          ) : feedback ? (
            activeTab === "review" ? (
              <div className="flex flex-col gap-6 sm:gap-8 animate-in fade-in duration-300">
                <Summary feedback={feedback} />
                <ATS
                  score={feedback.ATS?.score || 0}
                  suggestions={feedback.ATS?.tips || []}
                  onGenerateSolution={handleGenerateATSSolution}
                  onApplyToDraft={handleApplyToDraft}
                />
                <Details
                  feedback={feedback}
                  onGenerateSolution={handleGenerateCategorySolution}
                  onApplyToDraft={handleApplyToDraft}
                />
              </div>
            ) : (
              <div className="animate-in fade-in duration-300">
                <ImprovedResumeDraft
                  draft={resumeData?.improvedDraft}
                  jobTitle={resumeData?.jobTitle}
                  originalFeedback={feedback}
                  originalResumeText={resumeData?.resumeText}
                  queuedNotes={queuedNotes}
                  onGenerateDraft={handleGenerateImprovedDraft}
                  onSaveDraft={handleSaveImprovedDraft}
                  onRescoreDraft={handleRescoreDraft}
                />
              </div>
            )
          ) : (
            <div className="flex flex-col gap-6 animate-pulse" aria-label="Loading review">
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 h-44" />
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 h-56" />
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 h-48" />
            </div>
          )}
        </section>
      </div>
    </main>
  );
};

export default Resume;
