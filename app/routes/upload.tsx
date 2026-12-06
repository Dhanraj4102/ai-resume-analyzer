import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLoaderData, useNavigate } from "react-router";
import type { Route } from "./+types/upload";
import Navbar from "~/components/Navbar";
import FileUploader from "~/components/FileUploader";
import { preloadPdfJs, processPdfForUpload } from "~/lib/pdf2img";
import { requireSessionUser } from "~/lib/auth.server";
import { saveFileBlob, saveResumeRecord } from "~/lib/storage";
import { callAIService } from "~/lib/aiClient";
import { getClientAISettings } from "~/lib/clientAI";
import { extractErrorMessage, generateUUID } from "~/lib/utils";
import { DEFAULT_AI_MODELS } from "../../constants";

export const meta = () => [
  { title: "Resumind | Upload" },
  {
    name: "description",
    content: "Upload your resume for an ATS score, solutions, and rewrite",
  },
];

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireSessionUser(request);
  return { user };
}

interface ProviderStatus {
  configured: boolean;
  provider: string;
  model: string;
  message?: string;
}

const PROCESS_STEPS = [
  { key: "pdf", label: "Reading PDF & creating preview" },
  { key: "save", label: "Saving files to local storage" },
  { key: "ai", label: "Running AI ATS & solution analysis" },
  { key: "done", label: "Finalizing review" },
] as const;

type ProcessStepIndex = 0 | 1 | 2 | 3;

const Upload = () => {
  const { user } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [isProcessing, setIsProcessing] = useState(false);
  const [activeStep, setActiveStep] = useState<ProcessStepIndex>(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(
    null
  );
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let isActive = true;
    const personal = getClientAISettings(user.id);

    fetch("/api/ai")
      .then((res) => res.json())
      .then((status: ProviderStatus) => {
        if (!isActive) return;
        if (personal) {
          setProviderStatus({
            configured: true,
            provider: personal.provider,
            model: personal.model || DEFAULT_AI_MODELS[personal.provider],
            message: status.message,
          });
        } else {
          setProviderStatus(status);
        }
      })
      .catch(() => {
        if (isActive && personal) {
          setProviderStatus({
            configured: true,
            provider: personal.provider,
            model: personal.model || DEFAULT_AI_MODELS[personal.provider],
          });
        }
      });
    return () => {
      isActive = false;
    };
  }, [user.id]);

  useEffect(() => {
    if (!isProcessing) {
      setElapsedSeconds(0);
      return;
    }

    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [isProcessing]);

  const handleFileSelect = (selectedFile: File | null) => {
    setFile(selectedFile);
    if (selectedFile) {
      setErrorText(null);
      preloadPdfJs();
    }
  };

  const handleAnalyze = async ({
    companyName,
    jobTitle,
    jobDescription,
    file,
  }: {
    companyName: string;
    jobTitle: string;
    jobDescription: string;
    file: File;
  }) => {
    setIsProcessing(true);
    setActiveStep(0);
    setErrorText(null);

    try {
      if (file.size === 0) {
        throw new Error("The selected PDF file is empty.");
      }
      if (
        file.type &&
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")
      ) {
        throw new Error("Please select a valid PDF file.");
      }

      setStatusText("Reading PDF & creating compressed preview...");
      const pdfResult = await processPdfForUpload(file);
      if (pdfResult.imageUrl) {
        URL.revokeObjectURL(pdfResult.imageUrl);
      }
      if (!isMountedRef.current) return;

      const uuid = generateUUID();
      const imageExt =
        pdfResult.imageFile.type === "image/webp" ? "webp" : "jpg";
      const resumePath = `local://resumes/${uuid}.pdf`;
      const imagePath = `local://previews/${uuid}.${imageExt}`;

      setActiveStep(1);
      setStatusText("Saving files locally...");
      await Promise.all([
        saveFileBlob(resumePath, file, user.id),
        saveFileBlob(imagePath, pdfResult.imageFile, user.id),
      ]);
      if (!isMountedRef.current) return;

      setActiveStep(2);
      setStatusText(
        `Analyzing with ${providerStatus?.provider || "AI"}...`
      );
      const feedback = await callAIService<Feedback>(
        {
          task: "feedback",
          resumeText: pdfResult.resumeText,
          jobTitle,
          jobDescription,
        },
        user.id
      );
      if (!isMountedRef.current) return;

      setActiveStep(3);
      const data: Resume = {
        id: uuid,
        userId: user.id,
        resumePath,
        imagePath,
        companyName,
        jobTitle,
        jobDescription,
        resumeText: pdfResult.resumeText,
        createdAt: new Date().toISOString(),
        feedback,
      };

      await saveResumeRecord(data);
      if (!isMountedRef.current) return;

      setStatusText("Analysis complete, opening review...");
      navigate(`/resume/${uuid}`);
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorText(extractErrorMessage(err));
      setStatusText("");
      setIsProcessing(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!file) {
      setErrorText("Please upload a PDF resume before analyzing.");
      return;
    }

    const form = e.currentTarget;
    const formData = new FormData(form);

    const companyName = ((formData.get("company-name") as string) || "").trim();
    const jobTitle = ((formData.get("job-title") as string) || "").trim();
    const jobDescription = (
      (formData.get("job-description") as string) || ""
    ).trim();

    handleAnalyze({ companyName, jobTitle, jobDescription, file });
  };

  const progressPercent = Math.min(95, (activeStep + 1) * 24);

  return (
    <main className="bg-[url('/images/bg-main.svg')] bg-cover bg-top">
      <Navbar />
      <section className="main-section">
        <div className="page-heading">
          <h1>Smart feedback for your dream job</h1>

          {isProcessing ? (
            <div className="w-full max-w-lg gradient-border mt-2">
              <div className="bg-white rounded-2xl p-6 sm:p-8 flex flex-col gap-5 text-left">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="size-3 rounded-full bg-[#606beb] animate-ping" />
                    <p className="text-base sm:text-lg font-semibold text-gray-900">
                      {statusText}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-gray-500 shrink-0">
                    {elapsedSeconds}s
                  </span>
                </div>

                <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full primary-gradient rounded-full transition-all duration-500"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <div className="flex flex-col gap-2.5">
                  {PROCESS_STEPS.map((step, idx) => {
                    const isDone = idx < activeStep;
                    const isCurrent = idx === activeStep;
                    return (
                      <div
                        key={step.key}
                        className={`flex items-center gap-3 text-xs sm:text-sm ${
                          isDone
                            ? "text-emerald-700 font-medium"
                            : isCurrent
                              ? "text-[#4957eb] font-semibold"
                              : "text-gray-400"
                        }`}
                      >
                        <span
                          className={`size-5 rounded-full flex items-center justify-center text-xs shrink-0 ${
                            isDone
                              ? "bg-badge-green text-badge-green-text"
                              : isCurrent
                                ? "bg-indigo-100 text-[#4957eb]"
                                : "bg-gray-100 text-gray-400"
                          }`}
                        >
                          {isDone ? "✓" : idx + 1}
                        </span>
                        <span>{step.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <h2>Drop your resume for an ATS score and improvement tips</h2>
          )}

          {providerStatus && !providerStatus.configured && (
            <div className="w-full max-w-2xl rounded-2xl bg-badge-yellow text-badge-yellow-text px-4 py-3 text-left text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-3">
              <span>Setup needed: {providerStatus.message}</span>
              <Link
                to="/account#ai-settings"
                prefetch="intent"
                className="px-3.5 py-1.5 rounded-full bg-white text-gray-900 font-semibold text-xs shadow-sm hover:bg-gray-50 shrink-0"
              >
                Configure AI Key →
              </Link>
            </div>
          )}

          {providerStatus?.configured && !isProcessing && (
            <div className="inline-flex items-center gap-2 rounded-full bg-white/95 border border-light-blue-200 px-3.5 py-1 text-xs font-medium text-gray-600 shadow-sm">
              <span className="size-2 rounded-full bg-emerald-500" />
              <span>
                Active AI Provider:{" "}
                <strong className="uppercase text-gray-800">
                  {providerStatus.provider}
                </strong>{" "}
                ({providerStatus.model})
              </span>
              <Link
                to="/account#ai-settings"
                prefetch="intent"
                className="text-[#4957eb] hover:underline font-semibold ml-1"
              >
                Settings
              </Link>
            </div>
          )}

          {errorText && (
            <div className="w-full max-w-2xl rounded-2xl bg-badge-red text-badge-red-text px-4 py-3 text-left text-xs sm:text-sm font-medium">
              Error: {errorText}
            </div>
          )}

          <div
            className={
              isProcessing
                ? "hidden"
                : "w-full max-w-2xl bg-white/95 border border-white rounded-3xl shadow-sm p-5 sm:p-8 mt-2"
            }
          >
            <form id="upload-form" onSubmit={handleSubmit}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 w-full">
                <div className="form-div">
                  <label htmlFor="company-name">Company Name</label>
                  <input
                    type="text"
                    name="company-name"
                    placeholder="e.g. Stripe"
                    id="company-name"
                  />
                </div>

                <div className="form-div">
                  <label htmlFor="job-title">Job Title</label>
                  <input
                    type="text"
                    name="job-title"
                    placeholder="e.g. Frontend Engineer"
                    id="job-title"
                  />
                </div>
              </div>

              <div className="form-div">
                <label htmlFor="job-description">Job Description</label>
                <textarea
                  rows={5}
                  name="job-description"
                  placeholder="Paste the job description to get tailored keyword and skill matches..."
                  id="job-description"
                />
              </div>

              <div className="form-div">
                <label htmlFor="uploader">Upload Resume</label>
                <FileUploader onFileSelect={handleFileSelect} />
              </div>

              <button
                className="primary-button text-base sm:text-lg py-3"
                type="submit"
                disabled={isProcessing}
              >
                {isProcessing ? "Analyzing..." : "Analyze Resume"}
              </button>
            </form>
          </div>
        </div>
      </section>
    </main>
  );
};

export default Upload;
