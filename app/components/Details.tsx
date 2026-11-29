import { cn } from "~/lib/utils";
import SolutionBox from "~/components/SolutionBox";
import {
  Accordion,
  AccordionContent,
  AccordionHeader,
  AccordionItem,
} from "./Accordion";

const ScoreBadge = ({ score }: { score: number }) => {
  return (
    <div
      className={cn(
        "flex flex-row gap-1 items-center px-2.5 py-0.5 rounded-[96px] shrink-0",
        score > 69
          ? "bg-badge-green"
          : score > 39
            ? "bg-badge-yellow"
            : "bg-badge-red"
      )}
    >
      <img
        src={score > 69 ? "/icons/check.svg" : "/icons/warning.svg"}
        alt="score"
        className="size-3.5 sm:size-4"
      />
      <p
        className={cn(
          "text-xs sm:text-sm font-medium",
          score > 69
            ? "text-badge-green-text"
            : score > 39
              ? "text-badge-yellow-text"
              : "text-badge-red-text"
        )}
      >
        {score}/100
      </p>
    </div>
  );
};

const CategoryHeader = ({
  title,
  categoryScore,
}: {
  title: string;
  categoryScore: number;
}) => {
  return (
    <div className="flex flex-row flex-wrap gap-2.5 sm:gap-4 items-center py-1.5">
      <p className="text-lg sm:text-2xl font-semibold text-gray-900">{title}</p>
      <ScoreBadge score={categoryScore} />
    </div>
  );
};

const CategoryContent = ({
  category,
  tips,
  onGenerateSolution,
  onApplyToDraft,
}: {
  category: FeedbackCategoryKey;
  tips: FeedbackTip[];
  onGenerateSolution?: (
    category: FeedbackCategoryKey,
    tipIndex: number,
    userContext?: string
  ) => Promise<void>;
  onApplyToDraft?: (
    solution: string,
    originalSnippet?: string
  ) => Promise<void> | void;
}) => {
  return (
    <div className="flex flex-col gap-4 items-center w-full">
      <div className="bg-gray-50 w-full rounded-xl px-4 sm:px-5 py-3.5 sm:py-4 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {tips.map((tip, index) => (
          <div className="flex flex-row gap-2 items-start" key={index}>
            <img
              src={
                tip.type === "good" ? "/icons/check.svg" : "/icons/warning.svg"
              }
              alt="score"
              className="size-4 sm:size-5 shrink-0 mt-0.5"
            />
            <p className="text-sm sm:text-base text-gray-600 leading-snug">
              {tip.tip}
            </p>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3.5 sm:gap-4 w-full">
        {tips.map((tip, index) => (
          <div
            key={index + tip.tip}
            className={cn(
              "flex flex-col gap-2 rounded-2xl p-4 sm:p-5",
              tip.type === "good"
                ? "bg-green-50 border border-green-200 text-green-800"
                : "bg-yellow-50 border border-yellow-200 text-yellow-800"
            )}
          >
            <div className="flex flex-row gap-2 items-start">
              <img
                src={
                  tip.type === "good"
                    ? "/icons/check.svg"
                    : "/icons/warning.svg"
                }
                alt="score"
                className="size-4 sm:size-5 shrink-0 mt-1"
              />
              <p className="text-base sm:text-lg font-semibold leading-snug">
                {tip.tip}
              </p>
            </div>
            <p className="text-sm sm:text-base leading-relaxed">
              {tip.explanation}
            </p>

            {tip.type === "improve" && (
              <SolutionBox
                originalSnippet={tip.originalSnippet}
                solution={tip.solution}
                onGenerateSolution={
                  onGenerateSolution
                    ? (userContext) =>
                        onGenerateSolution(category, index, userContext)
                    : undefined
                }
                onApplyToDraft={onApplyToDraft}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

interface DetailsProps {
  feedback: Feedback;
  onGenerateSolution?: (
    category: FeedbackCategoryKey,
    tipIndex: number,
    userContext?: string
  ) => Promise<void>;
  onApplyToDraft?: (
    solution: string,
    originalSnippet?: string
  ) => Promise<void> | void;
}

const Details = ({
  feedback,
  onGenerateSolution,
  onApplyToDraft,
}: DetailsProps) => {
  const categories: {
    id: string;
    key: FeedbackCategoryKey;
    title: string;
  }[] = [
    { id: "tone-style", key: "toneAndStyle", title: "Tone & Style" },
    { id: "content", key: "content", title: "Content" },
    { id: "structure", key: "structure", title: "Structure" },
    { id: "skills", key: "skills", title: "Skills" },
  ];

  return (
    <div className="flex flex-col gap-4 w-full bg-white rounded-2xl shadow-md border border-gray-100 p-2 sm:p-4">
      <Accordion>
        {categories.map(({ id, key, title }) => (
          <AccordionItem key={id} id={id}>
            <AccordionHeader itemId={id}>
              <CategoryHeader
                title={title}
                categoryScore={feedback[key].score}
              />
            </AccordionHeader>
            <AccordionContent itemId={id}>
              <CategoryContent
                category={key}
                tips={feedback[key].tips}
                onGenerateSolution={onGenerateSolution}
                onApplyToDraft={onApplyToDraft}
              />
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
};

export default Details;
