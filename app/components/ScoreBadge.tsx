import type { FC } from "react";
import { cn } from "~/lib/utils";
import { clampScore, getScoreTier } from "~/lib/validation";

interface ScoreBadgeProps {
  score: number;
  showNumeric?: boolean;
}

const ScoreBadge: FC<ScoreBadgeProps> = ({ score, showNumeric = false }) => {
  const safeScore = clampScore(score);
  const tier = getScoreTier(safeScore);

  const badgeStyles =
    tier === "strong"
      ? "bg-badge-green text-badge-green-text"
      : tier === "good"
        ? "bg-badge-yellow text-badge-yellow-text"
        : "bg-badge-red text-badge-red-text";

  const badgeText =
    tier === "strong"
      ? "Strong"
      : tier === "good"
        ? "Good Start"
        : "Needs Work";

  if (showNumeric) {
    return (
      <div
        className={cn(
          "flex flex-row gap-1 items-center px-2.5 py-0.5 rounded-[96px] shrink-0",
          badgeStyles
        )}
      >
        <img
          src={tier === "strong" ? "/icons/check.svg" : "/icons/warning.svg"}
          alt={badgeText}
          className="size-3.5 sm:size-4"
        />
        <p className="text-xs sm:text-sm font-medium">{safeScore}/100</p>
      </div>
    );
  }

  return (
    <div className={cn("px-3 py-1 rounded-full shrink-0", badgeStyles)}>
      <p className="text-xs sm:text-sm font-medium">{badgeText}</p>
    </div>
  );
};

export default ScoreBadge;
