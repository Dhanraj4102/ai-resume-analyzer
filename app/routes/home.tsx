import type { Route } from "./+types/home";
import Navbar from "~/components/Navbar";
import ResumeCard from "~/components/ResumeCard";
import { useEffect, useMemo, useState } from "react";
import { Link, useLoaderData } from "react-router";
import { requireSessionUser } from "~/lib/auth.server";
import { deleteResumeRecord, listResumeRecords } from "~/lib/storage";
import { extractErrorMessage } from "~/lib/utils";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Resumind" },
    { name: "description", content: "Smart feedback for your dream job!" },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireSessionUser(request);
  return { user };
}

type ScoreFilter = "all" | "strong" | "needs-work";
type SortOption = "newest" | "highest" | "lowest";

export default function Home() {
  const { user } = useLoaderData<typeof loader>();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [loadingResumes, setLoadingResumes] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [scoreFilter, setScoreFilter] = useState<ScoreFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  useEffect(() => {
    let isActive = true;

    const loadResumes = async () => {
      try {
        setStorageError(null);
        const stored = await listResumeRecords(user.id);
        if (isActive) {
          setResumes(
            stored.filter(
              (r) => r && typeof r.feedback === "object" && r.feedback !== null
            )
          );
        }
      } catch (err) {
        if (isActive) {
          setStorageError(extractErrorMessage(err));
        }
      } finally {
        if (isActive) {
          setLoadingResumes(false);
        }
      }
    };

    loadResumes();

    return () => {
      isActive = false;
    };
  }, [user.id]);

  const handleDeleteResume = async (id: string) => {
    try {
      setStorageError(null);
      await deleteResumeRecord(id, user.id);
      setResumes((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setStorageError(extractErrorMessage(err));
    }
  };

  const filteredResumes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return resumes
      .filter((r) => {
        if (query) {
          const company = (r.companyName || "").toLowerCase();
          const title = (r.jobTitle || "").toLowerCase();
          if (!company.includes(query) && !title.includes(query)) {
            return false;
          }
        }
        const score = r.feedback?.overallScore || 0;
        if (scoreFilter === "strong" && score < 70) return false;
        if (scoreFilter === "needs-work" && score >= 70) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "highest") {
          return (
            (b.feedback?.overallScore || 0) - (a.feedback?.overallScore || 0)
          );
        }
        if (sortBy === "lowest") {
          return (
            (a.feedback?.overallScore || 0) - (b.feedback?.overallScore || 0)
          );
        }
        return (b.createdAt || "").localeCompare(a.createdAt || "");
      });
  }, [resumes, searchQuery, scoreFilter, sortBy]);

  return (
    <main className="bg-[url('/images/bg-main.svg')] bg-cover bg-top">
      <Navbar />
      <section className="main-section">
        <div className="page-heading py-6 sm:py-12">
          <h1>Track Applications & Your Resume Ratings</h1>

          {!loadingResumes && resumes.length === 0 ? (
            <h2>
              Welcome, {user.name}. Upload your first resume to get feedback and
              solutions.
            </h2>
          ) : (
            <h2>Review Your Submissions And Check AI-Powered Feedback.</h2>
          )}
        </div>

        {loadingResumes && (
          <div className="resumes-section" aria-label="Loading resumes">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="resume-card animate-pulse">
                <div className="resume-card-header">
                  <div className="flex flex-col gap-2 flex-1">
                    <div className="h-5 w-32 bg-gray-200 rounded-md" />
                    <div className="h-4 w-24 bg-gray-100 rounded-md" />
                  </div>
                  <div className="size-16 rounded-full bg-gray-100 shrink-0" />
                </div>
                <div className="gradient-border flex-1 min-h-[240px]">
                  <div className="w-full h-[290px] sm:h-[310px] rounded-xl bg-gray-100" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loadingResumes && resumes.length > 0 && (
          <>
            <div className="w-full max-w-[1200px] mx-auto bg-white/95 border border-white rounded-2xl shadow-sm p-3 sm:p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <input
                type="search"
                aria-label="Search resumes by company or job title"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by company or role..."
                className="!p-2.5 !px-4 !text-sm !rounded-xl border border-gray-200 !shadow-none md:max-w-xs"
              />

              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
                <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-full">
                  {(
                    [
                      { key: "all", label: "All" },
                      { key: "strong", label: "70+ Strong" },
                      { key: "needs-work", label: "<70 Needs Work" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setScoreFilter(item.key)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        scoreFilter === item.key
                          ? "primary-gradient text-white shadow-sm"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Sort resumes"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs sm:text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#8e98ff]/40 cursor-pointer"
                >
                  <option value="newest">Newest First</option>
                  <option value="highest">Highest Score</option>
                  <option value="lowest">Lowest Score</option>
                </select>
              </div>
            </div>

            {filteredResumes.length > 0 ? (
              <div className="resumes-section">
                {filteredResumes.map((resume) => (
                  <ResumeCard
                    key={resume.id}
                    resume={resume}
                    onDelete={handleDeleteResume}
                  />
                ))}
              </div>
            ) : (
              <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 p-6 text-center flex flex-col items-center gap-3">
                <p className="text-sm sm:text-base font-medium text-gray-700">
                  No resumes match your current filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setScoreFilter("all");
                  }}
                  className="px-4 py-2 rounded-full bg-gray-100 hover:bg-gray-200 text-xs sm:text-sm font-semibold text-gray-700 cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            )}
          </>
        )}

        {storageError && (
          <div
            role="alert"
            className="w-full max-w-2xl rounded-2xl bg-badge-red text-badge-red-text px-4 py-3 text-xs sm:text-sm font-medium text-center"
          >
            Failed to access local storage: {storageError}
          </div>
        )}

        {!loadingResumes && !storageError && resumes.length === 0 && (
          <div className="w-full max-w-3xl flex flex-col items-center gap-6 mt-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full">
              <div className="gradient-border">
                <div className="bg-white rounded-xl p-4 text-left h-full flex flex-col gap-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#606beb]">
                    Step 1
                  </span>
                  <p className="font-semibold text-gray-900">Upload PDF</p>
                  <p className="text-xs sm:text-sm text-gray-500">
                    Add your resume and target job description.
                  </p>
                </div>
              </div>
              <div className="gradient-border">
                <div className="bg-white rounded-xl p-4 text-left h-full flex flex-col gap-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#606beb]">
                    Step 2
                  </span>
                  <p className="font-semibold text-gray-900">
                    Get Fixes & Rewrites
                  </p>
                  <p className="text-xs sm:text-sm text-gray-500">
                    See ATS gaps, missing keywords, and copyable fixes.
                  </p>
                </div>
              </div>
              <div className="gradient-border">
                <div className="bg-white rounded-xl p-4 text-left h-full flex flex-col gap-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#606beb]">
                    Step 3
                  </span>
                  <p className="font-semibold text-gray-900">
                    Export Improved PDF
                  </p>
                  <p className="text-xs sm:text-sm text-gray-500">
                    Edit your AI-rewritten draft and export cleanly.
                  </p>
                </div>
              </div>
            </div>

            <Link
              to="/upload"
              prefetch="intent"
              className="primary-button w-fit px-8 py-3 text-base sm:text-xl font-semibold"
            >
              Upload Resume
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
