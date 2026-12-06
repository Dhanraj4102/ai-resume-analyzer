import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { redirect } from "react-router";
import { ensureEnvLoaded } from "~/lib/env.server";

const scryptAsync = promisify(crypto.scrypt);

const SESSION_COOKIE_NAME = "resumind_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;

interface StoredUser {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    createdAt: string;
    tokenVersion?: number;
}

interface SessionPayload {
    userId: string;
    email: string;
    name: string;
    exp: number;
    tv?: number;
}

interface KVConfig {
    url: string;
    token: string;
}

let cachedSecret: string | null = null;
let cachedSecretScope: string | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();
let resolvedFallbackDir: string | null = null;

function isServerlessRuntime(): boolean {
    return Boolean(
        process.env.VERCEL ||
            process.env.VERCEL_ENV ||
            process.env.AWS_LAMBDA_FUNCTION_NAME
    );
}

function getKVConfig(): KVConfig | null {
    ensureEnvLoaded();
    const url = (
        process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
    )?.trim();
    const token = (
        process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
    )?.trim();
    if (!url || !token) return null;
    return { url: url.replace(/\/+$/, ""), token };
}

async function kvCommand<T>(
    config: KVConfig,
    args: (string | number)[]
): Promise<T> {
    const response = await fetch(config.url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${config.token}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
    });

    const payload = (await response.json().catch(() => null)) as {
        result?: T;
        error?: string;
    } | null;

    if (!response.ok || payload?.error) {
        throw new Error(
            payload?.error ||
                `Auth storage request failed (${response.status}).`
        );
    }

    return payload?.result as T;
}

function getConfiguredDataDir(): string {
    const explicit = process.env.RESUMIND_DATA_DIR?.trim();
    if (explicit) {
        resolvedFallbackDir = null;
        return explicit;
    }
    if (isServerlessRuntime()) {
        return path.join(os.tmpdir(), "resumind-data");
    }
    return resolvedFallbackDir || path.resolve(process.cwd(), ".data");
}

function isEphemeralStorageMode(): boolean {
    return (
        !getKVConfig() &&
        !process.env.RESUMIND_DATA_DIR?.trim() &&
        (isServerlessRuntime() || resolvedFallbackDir !== null)
    );
}

async function ensureWritableDataDir(): Promise<string> {
    const primary = getConfiguredDataDir();
    try {
        await fs.mkdir(primary, { recursive: true });
        return primary;
    } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (
            !process.env.RESUMIND_DATA_DIR?.trim() &&
            (code === "ENOENT" ||
                code === "EROFS" ||
                code === "EACCES" ||
                code === "EPERM")
        ) {
            const tmpDir = path.join(os.tmpdir(), "resumind-data");
            await fs.mkdir(tmpDir, { recursive: true });
            resolvedFallbackDir = tmpDir;
            return tmpDir;
        }
        throw err;
    }
}

function getUsersFile(dir: string = getConfiguredDataDir()): string {
    return path.join(dir, "users.json");
}

function getSecretFile(dir: string): string {
    return path.join(dir, ".auth-secret");
}

async function getAuthSecret(): Promise<string> {
    ensureEnvLoaded();

    const envSecret = process.env.AUTH_SECRET?.trim();
    if (envSecret && envSecret.length >= 16) {
        return envSecret;
    }

    const kv = getKVConfig();
    if (kv) {
        const kvScope = `kv:${kv.url}`;
        if (cachedSecret && cachedSecretScope === kvScope) {
            return cachedSecret;
        }
        const existing = await kvCommand<string | null>(kv, [
            "GET",
            "resumind:auth_secret",
        ]);
        if (existing && existing.length >= 32) {
            cachedSecret = existing;
            cachedSecretScope = kvScope;
            return existing;
        }
        const generated = crypto.randomBytes(32).toString("hex");
        await kvCommand(kv, ["SET", "resumind:auth_secret", generated, "NX"]);
        const persisted =
            (await kvCommand<string | null>(kv, ["GET", "resumind:auth_secret"])) ||
            generated;
        cachedSecret = persisted;
        cachedSecretScope = kvScope;
        return persisted;
    }

    const currentDir = await ensureWritableDataDir();
    if (cachedSecret && cachedSecretScope === currentDir) {
        return cachedSecret;
    }

    const secretFile = getSecretFile(currentDir);
    try {
        const existing = (await fs.readFile(secretFile, "utf8")).trim();
        if (existing.length >= 32) {
            cachedSecret = existing;
            cachedSecretScope = currentDir;
            return existing;
        }
    } catch {
        // Secret file does not exist yet
    }

    const generated = crypto.randomBytes(32).toString("hex");
    await fs.writeFile(secretFile, generated, { encoding: "utf8", mode: 0o600 });
    cachedSecret = generated;
    cachedSecretScope = currentDir;
    return generated;
}

async function readUsers(): Promise<StoredUser[]> {
    try {
        const raw = await fs.readFile(getUsersFile(), "utf8");
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
    } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
            return [];
        }
        throw err;
    }
}

async function writeUsers(users: StoredUser[]): Promise<void> {
    const dir = await ensureWritableDataDir();
    const usersFile = getUsersFile(dir);
    const tempFile = `${usersFile}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tempFile, JSON.stringify(users, null, 2), "utf8");
    await fs.rename(tempFile, usersFile);
}

async function kvGetUserById(
    kv: KVConfig,
    userId: string
): Promise<StoredUser | null> {
    const raw = await kvCommand<string | null>(kv, [
        "GET",
        `resumind:user:id:${userId}`,
    ]);
    if (!raw) return null;
    try {
        return JSON.parse(raw) as StoredUser;
    } catch {
        return null;
    }
}

async function kvGetUserByEmail(
    kv: KVConfig,
    cleanEmail: string
): Promise<StoredUser | null> {
    const userId = await kvCommand<string | null>(kv, [
        "GET",
        `resumind:user:email:${cleanEmail}`,
    ]);
    if (!userId) return null;
    return kvGetUserById(kv, userId);
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = writeQueue.then(task, task);
    writeQueue = next.catch(() => {});
    return next;
}

async function hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = (await scryptAsync(password, salt, 64)) as Buffer;
    return `${salt}:${derived.toString("hex")}`;
}

async function verifyPassword(
    password: string,
    storedHash: string
): Promise<boolean> {
    const parts = storedHash.split(":");
    if (parts.length !== 2) return false;
    const [salt, originalHex] = parts;
    if (!salt || !originalHex) return false;

    const derived = (await scryptAsync(password, salt, 64)) as Buffer;
    const original = Buffer.from(originalHex, "hex");
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
}

function signToken(payload: SessionPayload, secret: string): string {
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
        "base64url"
    );
    const sig = crypto
        .createHmac("sha256", secret)
        .update(encoded)
        .digest("base64url");
    return `${encoded}.${sig}`;
}

function verifyToken(token: string, secret: string): SessionPayload | null {
    const dotIndex = token.indexOf(".");
    if (dotIndex <= 0) return null;

    const encoded = token.slice(0, dotIndex);
    const providedSig = token.slice(dotIndex + 1);
    if (!encoded || !providedSig) return null;

    const expectedSig = crypto
        .createHmac("sha256", secret)
        .update(encoded)
        .digest("base64url");

    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (
        providedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
        return null;
    }

    try {
        const parsed = JSON.parse(
            Buffer.from(encoded, "base64url").toString("utf8")
        ) as SessionPayload;
        if (
            !parsed ||
            typeof parsed.userId !== "string" ||
            typeof parsed.email !== "string" ||
            typeof parsed.name !== "string" ||
            typeof parsed.exp !== "number"
        ) {
            return null;
        }
        if (Date.now() > parsed.exp) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function parseCookies(header: string | null): Record<string, string> {
    if (!header) return {};
    const result: Record<string, string> = {};
    for (const part of header.split(";")) {
        const idx = part.indexOf("=");
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (key) {
            try {
                result[key] = decodeURIComponent(val);
            } catch {
                result[key] = val;
            }
        }
    }
    return result;
}

function isHttpsRequest(request: Request): boolean {
    try {
        const url = new URL(request.url);
        const forwardedProto = request.headers
            .get("x-forwarded-proto")
            ?.split(",")[0]
            ?.trim()
            .toLowerCase();
        return url.protocol === "https:" || forwardedProto === "https";
    } catch {
        return false;
    }
}

export async function createSessionCookie(
    user: AuthUser,
    request: Request,
    tokenVersion = 0
): Promise<string> {
    const secret = await getAuthSecret();
    const token = signToken(
        {
            userId: user.id,
            email: user.email,
            name: user.name,
            exp: Date.now() + SESSION_TTL_SECONDS * 1000,
            tv: tokenVersion,
        },
        secret
    );

    const parts = [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        `Max-Age=${SESSION_TTL_SECONDS}`,
    ];
    if (isHttpsRequest(request)) {
        parts.push("Secure");
    }
    return parts.join("; ");
}

export function createLogoutCookie(request?: Request): string {
    const parts = [
        `${SESSION_COOKIE_NAME}=`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        "Max-Age=0",
    ];
    if (request && isHttpsRequest(request)) {
        parts.push("Secure");
    }
    return parts.join("; ");
}

export function getSafeRedirectPath(rawNext: string | null): string {
    if (
        !rawNext ||
        !rawNext.startsWith("/") ||
        rawNext.startsWith("//") ||
        rawNext.startsWith("/\\") ||
        /[\r\n\0]/.test(rawNext)
    ) {
        return "/";
    }
    try {
        const parsed = new URL(rawNext, "http://localhost");
        if (parsed.origin !== "http://localhost") {
            return "/";
        }
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
        return "/";
    }
}

export async function getSessionUser(
    request: Request
): Promise<AuthUser | null> {
    const cookies = parseCookies(request.headers.get("Cookie"));
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;

    const secret = await getAuthSecret();
    const payload = verifyToken(token, secret);
    if (!payload) return null;

    const kv = getKVConfig();
    if (kv) {
        const stored = await kvGetUserById(kv, payload.userId);
        if (!stored) return null;
        if ((stored.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
            return null;
        }
        return {
            id: stored.id,
            name: stored.name,
            email: stored.email,
        };
    }

    const users = await readUsers();
    const stored = users.find((u) => u.id === payload.userId);
    if (!stored) {
        if (isEphemeralStorageMode()) {
            return {
                id: payload.userId,
                name: payload.name,
                email: payload.email,
            };
        }
        return null;
    }

    const currentVersion = stored.tokenVersion ?? 0;
    const tokenVersion = payload.tv ?? 0;
    if (currentVersion !== tokenVersion) {
        return null;
    }

    return {
        id: stored.id,
        name: stored.name,
        email: stored.email,
    };
}

export async function requireSessionUser(
    request: Request
): Promise<AuthUser> {
    const user = await getSessionUser(request);
    if (!user) {
        const url = new URL(request.url);
        const target = `${url.pathname}${url.search}`;
        const nextParam =
            target && target !== "/"
                ? `?next=${encodeURIComponent(target)}`
                : "";
        throw redirect(`/auth${nextParam}`);
    }
    return user;
}

export class AuthValidationError extends Error {
    status: number;
    constructor(message: string, status = 400) {
        super(message);
        this.name = "AuthValidationError";
        this.status = status;
    }
}

export async function registerUser(
    {
        name,
        email,
        password,
    }: { name: string; email: string; password: string },
    request: Request
): Promise<{ user: AuthUser; cookie: string }> {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > MAX_NAME_LENGTH) {
        throw new AuthValidationError(
            `Name must be between 2 and ${MAX_NAME_LENGTH} characters.`
        );
    }
    if (
        cleanEmail.length > MAX_EMAIL_LENGTH ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
    ) {
        throw new AuthValidationError("Please enter a valid email address.");
    }
    if (password.length < 6 || password.length > MAX_PASSWORD_LENGTH) {
        throw new AuthValidationError(
            `Password must be between 6 and ${MAX_PASSWORD_LENGTH} characters long.`
        );
    }

    const passwordHash = await hashPassword(password);
    const kv = getKVConfig();

    if (kv) {
        const userId = crypto.randomUUID();
        const emailKey = `resumind:user:email:${cleanEmail}`;
        const claimed = await kvCommand<string | null>(kv, [
            "SET",
            emailKey,
            userId,
            "NX",
        ]);
        if (claimed !== "OK") {
            throw new AuthValidationError(
                "An account with this email already exists. Please sign in.",
                409
            );
        }

        const newUser: StoredUser = {
            id: userId,
            name: cleanName,
            email: cleanEmail,
            passwordHash,
            createdAt: new Date().toISOString(),
            tokenVersion: 0,
        };

        try {
            await kvCommand(kv, [
                "SET",
                `resumind:user:id:${userId}`,
                JSON.stringify(newUser),
            ]);
        } catch (err) {
            await kvCommand(kv, ["DEL", emailKey]).catch(() => {});
            throw err;
        }

        const user: AuthUser = {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
        };
        const cookie = await createSessionCookie(user, request, 0);
        return { user, cookie };
    }

    const user = await enqueueWrite(async () => {
        const users = await readUsers();
        if (users.some((u) => u.email === cleanEmail)) {
            throw new AuthValidationError(
                "An account with this email already exists. Please sign in.",
                409
            );
        }

        const newUser: StoredUser = {
            id: crypto.randomUUID(),
            name: cleanName,
            email: cleanEmail,
            passwordHash,
            createdAt: new Date().toISOString(),
            tokenVersion: 0,
        };

        users.push(newUser);
        await writeUsers(users);

        return {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
        } satisfies AuthUser;
    });

    const cookie = await createSessionCookie(user, request, 0);
    return { user, cookie };
}

export async function loginUser(
    { email, password }: { email: string; password: string },
    request: Request
): Promise<{ user: AuthUser; cookie: string }> {
    const cleanEmail = email.trim().toLowerCase();

    if (
        !cleanEmail ||
        !password ||
        cleanEmail.length > MAX_EMAIL_LENGTH ||
        password.length > MAX_PASSWORD_LENGTH
    ) {
        throw new AuthValidationError("Email and password are required.");
    }

    const kv = getKVConfig();
    const match = kv
        ? await kvGetUserByEmail(kv, cleanEmail)
        : (await readUsers()).find((u) => u.email === cleanEmail) || null;

    if (!match || !(await verifyPassword(password, match.passwordHash))) {
        throw new AuthValidationError("Invalid email or password.", 401);
    }

    const user: AuthUser = {
        id: match.id,
        name: match.name,
        email: match.email,
    };
    const cookie = await createSessionCookie(
        user,
        request,
        match.tokenVersion ?? 0
    );
    return { user, cookie };
}

export async function updateUserProfile(
    { userId, name }: { userId: string; name: string },
    request: Request
): Promise<{ user: AuthUser; cookie: string }> {
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > MAX_NAME_LENGTH) {
        throw new AuthValidationError(
            `Name must be between 2 and ${MAX_NAME_LENGTH} characters.`
        );
    }

    const kv = getKVConfig();
    if (kv) {
        const existing = await kvGetUserById(kv, userId);
        if (!existing) {
            throw new AuthValidationError("User account not found.", 404);
        }
        const updated: StoredUser = {
            ...existing,
            name: cleanName,
        };
        await kvCommand(kv, [
            "SET",
            `resumind:user:id:${userId}`,
            JSON.stringify(updated),
        ]);
        const user: AuthUser = {
            id: updated.id,
            name: updated.name,
            email: updated.email,
        };
        const cookie = await createSessionCookie(
            user,
            request,
            updated.tokenVersion ?? 0
        );
        return { user, cookie };
    }

    const { user, tokenVersion } = await enqueueWrite(async () => {
        const users = await readUsers();
        const index = users.findIndex((u) => u.id === userId);
        if (index === -1) {
            throw new AuthValidationError("User account not found.", 404);
        }

        users[index] = {
            ...users[index],
            name: cleanName,
        };
        await writeUsers(users);

        return {
            user: {
                id: users[index].id,
                name: users[index].name,
                email: users[index].email,
            } satisfies AuthUser,
            tokenVersion: users[index].tokenVersion ?? 0,
        };
    });

    const cookie = await createSessionCookie(user, request, tokenVersion);
    return { user, cookie };
}

export async function changeUserPassword({
    userId,
    currentPassword,
    newPassword,
}: {
    userId: string;
    currentPassword: string;
    newPassword: string;
}): Promise<{ user: AuthUser; tokenVersion: number }> {
    if (!currentPassword || currentPassword.length > MAX_PASSWORD_LENGTH) {
        throw new AuthValidationError("Current password is required.");
    }
    if (newPassword.length < 6 || newPassword.length > MAX_PASSWORD_LENGTH) {
        throw new AuthValidationError(
            `New password must be between 6 and ${MAX_PASSWORD_LENGTH} characters long.`
        );
    }

    const newHash = await hashPassword(newPassword);
    const kv = getKVConfig();

    if (kv) {
        const existing = await kvGetUserById(kv, userId);
        if (!existing) {
            throw new AuthValidationError("User account not found.", 404);
        }
        if (!(await verifyPassword(currentPassword, existing.passwordHash))) {
            throw new AuthValidationError("Current password is incorrect.", 401);
        }
        const nextVersion = (existing.tokenVersion ?? 0) + 1;
        const updated: StoredUser = {
            ...existing,
            passwordHash: newHash,
            tokenVersion: nextVersion,
        };
        await kvCommand(kv, [
            "SET",
            `resumind:user:id:${userId}`,
            JSON.stringify(updated),
        ]);
        return {
            user: {
                id: updated.id,
                name: updated.name,
                email: updated.email,
            } satisfies AuthUser,
            tokenVersion: nextVersion,
        };
    }

    return enqueueWrite(async () => {
        const users = await readUsers();
        const index = users.findIndex((u) => u.id === userId);
        if (index === -1) {
            throw new AuthValidationError("User account not found.", 404);
        }

        if (!(await verifyPassword(currentPassword, users[index].passwordHash))) {
            throw new AuthValidationError("Current password is incorrect.", 401);
        }

        const nextVersion = (users[index].tokenVersion ?? 0) + 1;
        users[index] = {
            ...users[index],
            passwordHash: newHash,
            tokenVersion: nextVersion,
        };
        await writeUsers(users);

        return {
            user: {
                id: users[index].id,
                name: users[index].name,
                email: users[index].email,
            } satisfies AuthUser,
            tokenVersion: nextVersion,
        };
    });
}
