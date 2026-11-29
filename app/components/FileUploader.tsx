import { useCallback, useState } from "react";
import { useDropzone, type FileRejection } from "react-dropzone";
import { cn, formatSize } from "~/lib/utils";

interface FileUploaderProps {
  onFileSelect?: (file: File | null) => void;
}

const MAX_FILE_SIZE = 20 * 1024 * 1024;

const FileUploader = ({ onFileSelect }: FileUploaderProps) => {
  const [file, setFile] = useState<File | null>(null);
  const [rejectionError, setRejectionError] = useState<string | null>(null);

  const onDrop = useCallback(
    (acceptedFiles: File[], rejectedFiles: FileRejection[]) => {
      if (rejectedFiles.length > 0) {
        const firstError = rejectedFiles[0].errors[0];
        setRejectionError(
          firstError?.code === "file-too-large"
            ? `File exceeds ${formatSize(MAX_FILE_SIZE)} limit.`
            : "Please upload a valid PDF file."
        );
        return;
      }

      setRejectionError(null);
      const selectedFile = acceptedFiles[0] || null;
      setFile(selectedFile);
      onFileSelect?.(selectedFile);
    },
    [onFileSelect]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "application/pdf": [".pdf"] },
    maxSize: MAX_FILE_SIZE,
    multiple: false,
  });

  return (
    <div className="w-full gradient-border">
      <div
        {...getRootProps()}
        className={cn(
          "uploader-drag-area",
          isDragActive && "border-[#606beb] bg-indigo-50/50"
        )}
      >
        <input {...getInputProps()} id="uploader" />

        {file ? (
          <div
            className="uploader-selected-file"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/images/pdf.png"
                alt="pdf"
                className="size-9 sm:size-10 shrink-0"
              />
              <div className="min-w-0 text-left">
                <p className="text-sm font-medium text-gray-800 truncate max-w-[170px] sm:max-w-xs">
                  {file.name}
                </p>
                <p className="text-xs sm:text-sm text-gray-500">
                  {formatSize(file.size)}
                </p>
              </div>
            </div>

            <button
              type="button"
              aria-label="Remove selected file"
              className="p-2 rounded-full hover:bg-gray-200/70 transition-colors cursor-pointer shrink-0"
              onClick={(e) => {
                e.stopPropagation();
                setFile(null);
                setRejectionError(null);
                onFileSelect?.(null);
              }}
            >
              <img src="/icons/cross.svg" alt="remove" className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1.5">
            <div className="mx-auto w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center mb-1">
              <img
                src="/icons/info.svg"
                alt="upload"
                className="size-14 sm:size-16"
              />
            </div>

            <p className="text-base sm:text-lg text-gray-600">
              <span className="font-semibold text-gray-800">
                {isDragActive ? "Drop your PDF here" : "Click to upload"}
              </span>{" "}
              {!isDragActive && "or drag and drop"}
            </p>

            <p className="text-sm sm:text-base text-gray-500">
              PDF (max {formatSize(MAX_FILE_SIZE)})
            </p>

            {rejectionError && (
              <p className="mt-2 text-xs sm:text-sm font-medium text-red-600">
                {rejectionError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FileUploader;
