import type { FC } from "react";
import { cn } from "~/lib/utils";
import SolutionBox from "~/components/SolutionBox";

interface ATSProps {
  score: number;
  suggestions: ATSTip[];
  onGenerateSolution?: (tipIndex: number, userContext?: string) => Promise<void>;
  onApplyToDraft?: (
    solution: string,
    originalSnippet?: string
  ) => Promise<void> | void;
}

const ATS: FC<ATSProps> = ({
  score,
  suggestions,
  onGenerateSolution,
  onApplyToDraft,
}) => {
  return (
    <div
      className={cn(
        "rounded-2xl shadow-md border border-gray-100 w-full bg-gradient-to-b to-white p-5 sm:p-8 flex flex-col gap-4",
        score > 69
          ? "from-green-100"
          : score > 49
            ? "from-yellow-100"
            : "from-red-100"
      )}
    >
      <div className="flex flex-row gap-3 sm:gap-4 items-center">
        <img
          src={
            score > 69
              ? "/icons/ats-good.svg"
              : score > 49
                ? "/icons/ats-warning.svg"
                : "/icons/ats-bad.svg"
          }
          alt="ATS"
          className="w-8 h-8 sm:w-10 sm:h-10 shrink-0"
        />
        <p className="text-xl sm:text-2xl font-semibold text-gray-900">
          ATS Score - {score}/100
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <p className="font-medium text-base sm:text-xl text-gray-900">
          How well does your resume pass through Applicant Tracking Systems?
        </p>

        <p className="text-sm sm:text-base text-gray-600">
          Your resume was scanned like an employer would. Here&apos;s how it
          performed:
        </p>

        {suggestions.map((suggestion, index) => (
          <div className="flex flex-col gap-1.5" key={`${suggestion.tip}-${index}`}>
            <div className="flex flex-row gap-2.5 items-start">
              <img
                src={
                  suggestion.type === "good"
                    ? "/icons/check.svg"
                    : "/icons/warning.svg"
                }
                alt="ATS"
                className="w-4 h-4 shrink-0 mt-1"
              />
              <p className="text-sm sm:text-base text-gray-700 font-medium leading-relaxed">
                {suggestion.tip}
              </p>
            </div>

            {suggestion.type === "improve" && (
              <div className="pl-0 sm:pl-6">
                <SolutionBox
                  solution={suggestion.solution}
                  missingKeywords={suggestion.missingKeywords}
                  onGenerateSolution={
                    onGenerateSolution
                      ? (userContext) => onGenerateSolution(index, userContext)
                      : undefined
                  }
                  onApplyToDraft={onApplyToDraft}
                />
              </div>
            )}
          </div>
        ))}

        <p className="text-sm sm:text-base text-gray-500 pt-1">
          Want a better score? Improve your resume by applying the solutions
          listed above.
        </p>
      </div>
    </div>
  );
};

export default ATS;
