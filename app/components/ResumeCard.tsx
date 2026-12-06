import { useEffect, useState, type MouseEvent } from "react";
import { Link } from "react-router";
import ScoreCircle from "~/components/ScoreCircle";
import { getFileBlob } from "~/lib/storage";

interface ResumeCardProps {
  resume: Resume;
  onDelete?: (id: string) => void;
}

const ResumeCard = ({
  resume: { id, userId, companyName, jobTitle, createdAt, feedback, imagePath },
  onDelete,
}: ResumeCardProps) => {
  const [resumeUrl, setResumeUrl] = useState("");
  const [isLoadingPreview, setIsLoadingPreview] = useState(Boolean(imagePath));
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (!imagePath) {
      setIsLoadingPreview(false);
      return;
    }

    let isActive = true;
    let objectUrl = "";

    const loadResume = async () => {
      try {
        const blob = await getFileBlob(imagePath, userId);
        if (!blob || !isActive) return;
        objectUrl = URL.createObjectURL(blob);
        setResumeUrl(objectUrl);
      } catch {
        // Ignore preview load failures on card
      } finally {
        if (isActive) {
          setIsLoadingPreview(false);
        }
      }
    };

    loadResume();

    return () => {
      isActive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imagePath, userId]);

  const handleRequestDelete = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setConfirmingDelete(true);
  };

  const handleConfirmDelete = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onDelete?.(id);
  };

  const handleCancelDelete = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setConfirmingDelete(false);
  };

  return (
    <article className="resume-card group relative animate-in fade-in duration-300">
      <div className="resume-card-header">
        <Link
          to={`/resume/${id}`}
          prefetch="intent"
          className="flex flex-col gap-1 min-w-0 text-left after:absolute after:inset-0 after:rounded-[20px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#606beb] rounded-lg"
        >
          {companyName && (
            <h2 className="!text-lg sm:!text-xl !text-black font-bold break-words line-clamp-1">
              {companyName}
            </h2>
          )}
          {jobTitle && (
            <h3 className="text-sm sm:text-base break-words text-gray-500 line-clamp-1">
              {jobTitle}
            </h3>
          )}
          {!companyName && !jobTitle && (
            <h2 className="!text-lg sm:!text-xl !text-black font-bold">
              Resume
            </h2>
          )}
          {createdAt && (
            <span className="text-xs text-gray-400">
              {new Date(createdAt).toLocaleDateString()}
            </span>
          )}
        </Link>

        <div className="relative z-10 flex items-center gap-1.5 shrink-0">
          {!confirmingDelete && (
            <ScoreCircle score={feedback?.overallScore || 0} />
          )}
          {onDelete &&
            (!confirmingDelete ? (
              <button
                type="button"
                aria-label="Delete resume"
                title="Delete resume"
                onClick={handleRequestDelete}
                className="p-2 rounded-full text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
              >
                <img
                  src="/icons/cross.svg"
                  alt="Delete"
                  className="w-3.5 h-3.5"
                />
              </button>
            ) : (
              <div className="flex items-center gap-1 bg-red-50 border border-red-200 rounded-full px-2 py-1">
                <span className="text-[11px] font-semibold text-red-700 pl-1">
                  Delete?
                </span>
                <button
                  type="button"
                  aria-label="Confirm delete resume"
                  onClick={handleConfirmDelete}
                  className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 cursor-pointer"
                >
                  Yes
                </button>
                <button
                  type="button"
                  aria-label="Cancel delete resume"
                  onClick={handleCancelDelete}
                  className="px-2 py-0.5 rounded-full bg-white text-gray-700 text-[11px] font-medium hover:bg-gray-100 cursor-pointer"
                >
                  No
                </button>
              </div>
            ))}
        </div>
      </div>

      {resumeUrl ? (
        <div className="gradient-border flex-1 min-h-[240px]">
          <div className="w-full h-full overflow-hidden rounded-xl bg-white">
            <img
              src={resumeUrl}
              alt="resume"
              loading="lazy"
              decoding="async"
              className="w-full h-[290px] sm:h-[310px] object-cover object-top"
            />
          </div>
        </div>
      ) : (
        <div className="gradient-border flex-1 min-h-[240px] flex items-center justify-center">
          {isLoadingPreview ? (
            <div className="w-full h-[290px] sm:h-[310px] rounded-xl bg-white/70 animate-pulse" />
          ) : (
            <p className="text-sm text-gray-400">Preview unavailable</p>
          )}
        </div>
      )}
    </article>
  );
};

export default ResumeCard;
