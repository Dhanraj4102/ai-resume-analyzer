import ScoreGauge from "~/components/ScoreGauge";
import ScoreBadge from "~/components/ScoreBadge";
import { clampScore, getScoreTier } from "~/lib/validation";

const Category = ({ title, score }: { title: string; score: number }) => {
  const safeScore = clampScore(score);
  const tier = getScoreTier(safeScore);
  const textColor =
    tier === "strong"
      ? "text-green-600"
      : tier === "good"
        ? "text-yellow-600"
        : "text-red-600";

  return (
    <div className="resume-summary">
      <div className="category">
        <div className="flex flex-row flex-wrap gap-2 items-center">
          <p className="text-lg sm:text-xl font-medium text-gray-800">{title}</p>
          <ScoreBadge score={safeScore} />
        </div>
        <p className="text-lg sm:text-xl font-semibold text-gray-700 shrink-0">
          <span className={textColor}>{safeScore}</span>/100
        </p>
      </div>
    </div>
  );
};

const Summary = ({ feedback }: { feedback: Feedback }) => {
  return (
    <div className="bg-white rounded-2xl shadow-md border border-gray-100 w-full pb-2">
      <div className="flex flex-col sm:flex-row items-center text-center sm:text-left p-5 gap-4 sm:gap-8">
        <ScoreGauge score={feedback.overallScore} />

        <div className="flex flex-col gap-1.5">
          <h2 className="text-xl sm:text-2xl font-bold text-gray-900">
            Your Resume Score
          </h2>
          <p className="text-sm text-gray-500">
            This score is calculated based on the variables listed below.
          </p>
        </div>
      </div>

      <Category title="Tone & Style" score={feedback.toneAndStyle.score} />
      <Category title="Content" score={feedback.content.score} />
      <Category title="Structure" score={feedback.structure.score} />
      <Category title="Skills" score={feedback.skills.score} />
    </div>
  );
};

export default Summary;
