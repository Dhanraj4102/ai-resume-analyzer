const DB_NAME = "resumind-db";
const DB_VERSION = 1;
const RESUMES_STORE = "resumes";
const FILES_STORE = "files";

interface StoredFileRecord {
    path: string;
    userId?: string;
    blob: Blob;
    size: number;
    type: string;
    updatedAt: string;
}

export interface UserBackupPayload {
    version: 1;
    exportedAt: string;
    resumes: Resume[];
    files: {
        path: string;
        type: string;
        base64: string;
    }[];
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
        return Promise.reject(
            new Error("IndexedDB is not available in this environment.")
        );
    }

    if (dbPromise) {
        return dbPromise;
    }

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(RESUMES_STORE)) {
                db.createObjectStore(RESUMES_STORE, { keyPath: "id" });
            }
            if (!db.objectStoreNames.contains(FILES_STORE)) {
                db.createObjectStore(FILES_STORE, { keyPath: "path" });
            }
        };

        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => {
                db.close();
                dbPromise = null;
            };
            db.onclose = () => {
                dbPromise = null;
            };
            resolve(db);
        };

        request.onerror = () => {
            dbPromise = null;
            reject(request.error || new Error("Failed to open local database."));
        };

        request.onblocked = () => {
            dbPromise = null;
            reject(new Error("Database upgrade was blocked. Please close other tabs."));
        };
    });

    return dbPromise;
}

function runTransaction<T>(
    storeName: string,
    mode: IDBTransactionMode,
    executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
    return openDatabase().then(
        (db) =>
            new Promise<T>((resolve, reject) => {
                const tx = db.transaction(storeName, mode);
                const store = tx.objectStore(storeName);
                const request = executor(store);

                request.onsuccess = () => resolve(request.result);
                request.onerror = () =>
                    reject(request.error || new Error("Database operation failed."));
                tx.onerror = () =>
                    reject(tx.error || new Error("Database transaction failed."));
            })
    );
}

async function blobToBase64(blob: Blob): Promise<string> {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
}

function base64ToBlob(base64: string, type: string): Blob {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: type || "application/octet-stream" });
}

export async function saveFileBlob(
    path: string,
    blob: Blob,
    userId?: string
): Promise<void> {
    const record: StoredFileRecord = {
        path,
        userId,
        blob,
        size: blob.size,
        type: blob.type || "application/octet-stream",
        updatedAt: new Date().toISOString(),
    };
    await runTransaction(FILES_STORE, "readwrite", (store) => store.put(record));
}

export async function getFileBlob(
    path: string,
    userId?: string
): Promise<Blob | null> {
    const record = await runTransaction<StoredFileRecord | undefined>(
        FILES_STORE,
        "readonly",
        (store) => store.get(path)
    );
    if (!record) return null;
    if (userId && record.userId && record.userId !== userId) {
        return null;
    }
    return record.blob;
}

export async function listStoredFiles(
    userId?: string
): Promise<{ path: string; size: number; type: string }[]> {
    const records = await runTransaction<StoredFileRecord[]>(
        FILES_STORE,
        "readonly",
        (store) => store.getAll()
    );
    return (records || [])
        .filter((rec) => !userId || rec.userId === userId)
        .map(({ path, size, type }) => ({
            path,
            size,
            type,
        }));
}

export async function saveResumeRecord(resume: Resume): Promise<void> {
    const record: Resume = {
        ...resume,
        createdAt: resume.createdAt || new Date().toISOString(),
    };
    await runTransaction(RESUMES_STORE, "readwrite", (store) =>
        store.put(record)
    );
}

export async function getResumeRecord(
    id: string,
    userId?: string
): Promise<Resume | null> {
    const record = await runTransaction<Resume | undefined>(
        RESUMES_STORE,
        "readonly",
        (store) => store.get(id)
    );
    if (!record) return null;
    if (userId && record.userId !== userId) {
        return null;
    }
    return record;
}

export async function listResumeRecords(userId?: string): Promise<Resume[]> {
    const records = await runTransaction<Resume[]>(
        RESUMES_STORE,
        "readonly",
        (store) => store.getAll()
    );
    return (records || [])
        .filter((rec) => !userId || rec.userId === userId)
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

export async function deleteResumeRecord(
    id: string,
    userId?: string
): Promise<void> {
    const db = await openDatabase();
    const existing = await getResumeRecord(id, userId);
    if (!existing) return;

    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([RESUMES_STORE, FILES_STORE], "readwrite");
        const resumesStore = tx.objectStore(RESUMES_STORE);
        const filesStore = tx.objectStore(FILES_STORE);

        if (existing.resumePath) filesStore.delete(existing.resumePath);
        if (existing.imagePath) filesStore.delete(existing.imagePath);
        resumesStore.delete(id);

        tx.oncomplete = () => resolve();
        tx.onerror = () =>
            reject(tx.error || new Error("Failed to delete resume record."));
    });
}

export async function exportUserBackup(
    userId: string
): Promise<UserBackupPayload> {
    const [resumes, allFiles] = await Promise.all([
        listResumeRecords(userId),
        runTransaction<StoredFileRecord[]>(FILES_STORE, "readonly", (s) =>
            s.getAll()
        ),
    ]);

    const referencedPaths = new Set<string>();
    for (const r of resumes) {
        if (r.resumePath) referencedPaths.add(r.resumePath);
        if (r.imagePath) referencedPaths.add(r.imagePath);
    }

    const userFiles = (allFiles || []).filter(
        (f) => f.userId === userId || referencedPaths.has(f.path)
    );

    const serializedFiles = await Promise.all(
        userFiles.map(async (f) => ({
            path: f.path,
            type: f.type,
            base64: await blobToBase64(f.blob),
        }))
    );

    return {
        version: 1,
        exportedAt: new Date().toISOString(),
        resumes,
        files: serializedFiles,
    };
}

export async function importUserBackup(
    userId: string,
    raw: unknown
): Promise<{ importedResumes: number; importedFiles: number }> {
    if (!raw || typeof raw !== "object") {
        throw new Error("Invalid backup file format.");
    }

    const payload = raw as Partial<UserBackupPayload>;
    if (
        payload.version !== 1 ||
        !Array.isArray(payload.resumes) ||
        !Array.isArray(payload.files)
    ) {
        throw new Error(
            "Unsupported or corrupted backup file. Expected Resumind backup v1."
        );
    }

    const db = await openDatabase();
    const now = new Date().toISOString();

    const preparedFiles: StoredFileRecord[] = payload.files
        .filter(
            (f) =>
                f &&
                typeof f.path === "string" &&
                typeof f.base64 === "string"
        )
        .map((f) => {
            const blob = base64ToBlob(
                f.base64,
                typeof f.type === "string" ? f.type : "application/octet-stream"
            );
            return {
                path: f.path,
                userId,
                blob,
                size: blob.size,
                type: blob.type,
                updatedAt: now,
            };
        });

    const preparedResumes: Resume[] = payload.resumes
        .filter((r) => r && typeof r.id === "string" && r.feedback)
        .map((r) => ({
            ...r,
            userId,
        }));

    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([RESUMES_STORE, FILES_STORE], "readwrite");
        const resumesStore = tx.objectStore(RESUMES_STORE);
        const filesStore = tx.objectStore(FILES_STORE);

        for (const f of preparedFiles) filesStore.put(f);
        for (const r of preparedResumes) resumesStore.put(r);

        tx.oncomplete = () => resolve();
        tx.onerror = () =>
            reject(tx.error || new Error("Failed to restore backup."));
    });

    return {
        importedResumes: preparedResumes.length,
        importedFiles: preparedFiles.length,
    };
}

export async function wipeAllData(userId?: string): Promise<void> {
    const db = await openDatabase();

    if (!userId) {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([RESUMES_STORE, FILES_STORE], "readwrite");
            tx.objectStore(RESUMES_STORE).clear();
            tx.objectStore(FILES_STORE).clear();

            tx.oncomplete = () => resolve();
            tx.onerror = () =>
                reject(tx.error || new Error("Failed to wipe local data."));
        });
        return;
    }

    const [resumes, files] = await Promise.all([
        runTransaction<Resume[]>(RESUMES_STORE, "readonly", (s) => s.getAll()),
        runTransaction<StoredFileRecord[]>(FILES_STORE, "readonly", (s) =>
            s.getAll()
        ),
    ]);

    const resumeIdsToDelete = new Set<string>();
    const filePathsToDelete = new Set<string>();

    for (const r of resumes || []) {
        if (r.userId === userId) {
            resumeIdsToDelete.add(r.id);
            if (r.resumePath) filePathsToDelete.add(r.resumePath);
            if (r.imagePath) filePathsToDelete.add(r.imagePath);
        }
    }
    for (const f of files || []) {
        if (f.userId === userId) {
            filePathsToDelete.add(f.path);
        }
    }

    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([RESUMES_STORE, FILES_STORE], "readwrite");
        const resumesStore = tx.objectStore(RESUMES_STORE);
        const filesStore = tx.objectStore(FILES_STORE);

        for (const id of resumeIdsToDelete) resumesStore.delete(id);
        for (const path of filePathsToDelete) filesStore.delete(path);

        tx.oncomplete = () => resolve();
        tx.onerror = () =>
            reject(tx.error || new Error("Failed to wipe user data."));
    });
}
