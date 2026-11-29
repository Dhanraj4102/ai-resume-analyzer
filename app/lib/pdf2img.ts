export interface PdfConversionResult {
    imageUrl: string;
    file: File | null;
    error?: string;
}

export interface PdfUploadResult {
    resumeText: string;
    imageFile: File;
    imageUrl: string;
}

let pdfJsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function getPdfJs() {
    if (typeof window === "undefined") {
        throw new Error("PDF processing can only run in the browser");
    }

    if (!pdfJsPromise) {
        pdfJsPromise = import("pdfjs-dist").then((pdfjsLib) => {
            pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
            return pdfjsLib;
        });
    }

    return pdfJsPromise;
}

export function preloadPdfJs(): void {
    if (typeof window !== "undefined") {
        getPdfJs().catch(() => {
            // Ignore preload errors; they will surface on explicit upload
        });
    }
}

async function extractTextFromDocument(
    pdf: import("pdfjs-dist").PDFDocumentProxy
): Promise<string> {
    const pageNumbers = Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    const pageTexts = await Promise.all(
        pageNumbers.map(async (pageNum) => {
            const page = await pdf.getPage(pageNum);
            const textContent = await page.getTextContent();

            let pageStr = "";
            for (const item of textContent.items) {
                if ("str" in item) {
                    pageStr += item.str;
                    pageStr += item.hasEOL ? "\n" : " ";
                }
            }

            return pageStr
                .replace(/[ \t]+/g, " ")
                .replace(/\n{3,}/g, "\n\n")
                .trim();
        })
    );

    const fullText = pageTexts.filter(Boolean).join("\n\n").trim();
    if (!fullText) {
        throw new Error(
            "Could not extract text from this PDF. Please upload a text-based PDF (not a scanned image)."
        );
    }

    return fullText;
}

async function renderFirstPagePreview(
    pdf: import("pdfjs-dist").PDFDocumentProxy
): Promise<{ file: File; imageUrl: string }> {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
        throw new Error("Canvas context failed");
    }

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
        canvas,
        canvasContext: context,
        viewport,
    }).promise;

    const toCompressedBlob = (mimeType: string, quality: number) =>
        new Promise<Blob | null>((resolve) => {
            canvas.toBlob((blob) => resolve(blob), mimeType, quality);
        });

    let blob = await toCompressedBlob("image/webp", 0.82);
    let extension = "webp";
    let mimeType = "image/webp";

    if (!blob || blob.type !== "image/webp") {
        blob = await toCompressedBlob("image/jpeg", 0.85);
        extension = "jpg";
        mimeType = "image/jpeg";
    }

    if (!blob) {
        throw new Error("Failed to render resume preview image.");
    }

    const imageFile = new File([blob], `resume.${extension}`, {
        type: mimeType,
    });

    return {
        file: imageFile,
        imageUrl: URL.createObjectURL(blob),
    };
}

export async function processPdfForUpload(file: File): Promise<PdfUploadResult> {
    const pdfjsLib = await getPdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;

    try {
        const [resumeText, preview] = await Promise.all([
            extractTextFromDocument(pdf),
            renderFirstPagePreview(pdf),
        ]);

        return {
            resumeText,
            imageFile: preview.file,
            imageUrl: preview.imageUrl,
        };
    } finally {
        await pdf.destroy();
    }
}

export async function extractTextFromPdf(source: Blob | File): Promise<string> {
    const pdfjsLib = await getPdfJs();
    const arrayBuffer = await source.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    try {
        return await extractTextFromDocument(pdf);
    } finally {
        await pdf.destroy();
    }
}

export async function convertPdfToImage(
    file: File
): Promise<PdfConversionResult> {
    try {
        if (typeof window === "undefined") {
            return {
                imageUrl: "",
                file: null,
                error: "Cannot run on server",
            };
        }

        const pdfjsLib = await getPdfJs();
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

        try {
            const preview = await renderFirstPagePreview(pdf);
            return {
                imageUrl: preview.imageUrl,
                file: preview.file,
            };
        } finally {
            await pdf.destroy();
        }
    } catch (err) {
        return {
            imageUrl: "",
            file: null,
            error: `Failed: ${err}`,
        };
    }
}
