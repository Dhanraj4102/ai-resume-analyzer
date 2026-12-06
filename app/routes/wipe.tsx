import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLoaderData } from "react-router";
import type { Route } from "./+types/wipe";
import Navbar from "~/components/Navbar";
import { requireSessionUser } from "~/lib/auth.server";
import {
  exportUserBackup,
  importUserBackup,
  listResumeRecords,
  listStoredFiles,
  wipeAllData,
} from "~/lib/storage";
import { extractErrorMessage, formatSize } from "~/lib/utils";

export const meta = () => [
  { title: "Resumind | Storage" },
  { name: "description", content: "Manage locally stored resumes and files" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireSessionUser(request);
  return { user };
}

const WipeApp = () => {
  const { user } = useLoaderData<typeof loader>();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<
    { path: string; size: number; type: string }[]
  >([]);
  const [resumeCount, setResumeCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadFiles = useCallback(async () => {
    setIsLoading(true);
    try {
      const [items, resumes] = await Promise.all([
        listStoredFiles(user.id),
        listResumeRecords(user.id),
      ]);
      setFiles(items);
      setResumeCount(resumes.length);
    } catch (err) {
      setNotice({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setIsLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const handleDelete = async () => {
    setIsDeleting(true);
    setNotice(null);
    try {
      await wipeAllData(user.id);
      setConfirmWipe(false);
      await loadFiles();
      setNotice({ type: "success", text: "Local data cleared for your account." });
    } catch (err) {
      setNotice({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportBackup = async () => {
    setIsBackingUp(true);
    setNotice(null);
    try {
      const backup = await exportUserBackup(user.id);
      const blob = new Blob([JSON.stringify(backup)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `resumind-backup-${dateStr}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice({
        type: "success",
        text: `Exported ${backup.resumes.length} resume(s) and ${backup.files.length} file(s).`,
      });
    } catch (err) {
      setNotice({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsBackingUp(true);
    setNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const result = await importUserBackup(user.id, parsed);
      await loadFiles();
      setNotice({
        type: "success",
        text: `Restored ${result.importedResumes} resume(s) and ${result.importedFiles} file(s).`,
      });
    } catch (err) {
      setNotice({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setIsBackingUp(false);
    }
  };

  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);

  return (
    <main className="bg-[url('/images/bg-main.svg')] bg-cover bg-top">
      <Navbar />
      <section className="main-section">
        <div className="page-heading">
          <h1>Local Storage & Backup</h1>
          <h2>
            Resumes and AI drafts for{" "}
            <span className="font-semibold text-gray-900">{user.email}</span>{" "}
            stay privately in your browser&apos;s IndexedDB.
          </h2>
        </div>

        <div className="w-full max-w-2xl gradient-border">
          <div className="bg-white rounded-2xl p-5 sm:p-8 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-4">
              <div>
                <p className="text-base sm:text-lg font-semibold text-gray-900">
                  Stored Items ({resumeCount} resume{resumeCount === 1 ? "" : "s"})
                </p>
                <p className="text-xs sm:text-sm text-gray-500">
                  Total size: {formatSize(totalBytes)}
                </p>
              </div>
              <Link
                to="/"
                prefetch="intent"
                className="back-button text-xs sm:text-sm font-medium"
              >
                Back Home
              </Link>
            </div>

            {notice && (
              <div
                className={`rounded-xl px-4 py-2.5 text-xs sm:text-sm font-medium ${
                  notice.type === "success"
                    ? "bg-badge-green text-badge-green-text"
                    : "bg-badge-red text-badge-red-text"
                }`}
              >
                {notice.text}
              </div>
            )}

            {isLoading ? (
              <p className="text-sm text-gray-500">Loading stored files...</p>
            ) : files.length === 0 ? (
              <p className="text-sm text-gray-500 py-4 text-center">
                No stored files found.
              </p>
            ) : (
              <div className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1">
                {files.map((file) => (
                  <div
                    key={file.path}
                    className="flex flex-row items-center justify-between gap-4 bg-gray-50 rounded-xl px-4 py-2.5 text-xs sm:text-sm"
                  >
                    <span className="truncate font-mono text-gray-700">
                      {file.path}
                    </span>
                    <span className="text-gray-500 shrink-0">
                      {formatSize(file.size)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isBackingUp || (files.length === 0 && resumeCount === 0)}
                  onClick={handleExportBackup}
                  className="px-4 py-2.5 rounded-full bg-indigo-50 text-[#4957eb] hover:bg-indigo-100 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                >
                  {isBackingUp ? "Working..." : "Export Backup (.json)"}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isBackingUp}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                >
                  Import Backup
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!confirmWipe ? (
                  <button
                    type="button"
                    className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-full cursor-pointer disabled:opacity-50 text-xs sm:text-sm font-semibold transition-colors"
                    disabled={isDeleting || (files.length === 0 && resumeCount === 0)}
                    onClick={() => setConfirmWipe(true)}
                  >
                    Wipe My Data
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-full cursor-pointer disabled:opacity-50 text-xs sm:text-sm font-semibold transition-colors"
                      disabled={isDeleting}
                      onClick={handleDelete}
                    >
                      {isDeleting ? "Wiping..." : "Confirm Wipe My Data"}
                    </button>
                    <button
                      type="button"
                      className="px-4 py-2.5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-medium cursor-pointer"
                      disabled={isDeleting}
                      onClick={() => setConfirmWipe(false)}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};

export default WipeApp;
