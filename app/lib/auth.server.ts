import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { redirect } from "react-router";
import { ensureEnvLoaded } from "~/lib/env.server";

const SESSION_COOKIE_NAME = "resumind_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface StoredUser {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    createdAt: string;
}

interface SessionPayload {
    userId: string;
    email: string;
    name: string;
    exp: number;
}

let cachedSecret: string | null = null;
let cachedSecretDir: string | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

function getDataDir(): string {
    return (
        process.env.RESUMIND_DATA_DIR?.trim() ||
        path.resolve(process.cwd(), ".data")
    );
}

function getUsersFile(): string {
    return path.join(getDataDir(), "users.json");
}

function getSecretFile(): string {
    return path.join(getDataDir(), ".auth-secret");
}

async function ensureDataDir(): Promise<void> {
    await fs.mkdir(getDataDir(), { recursive: true });
}

async function getAuthSecret(): Promise<string> {
    ensureEnvLoaded();

    const envSecret = process.env.AUTH_SECRET?.trim();
    if (envSecret && envSecret.length >= 16) {
        return envSecret;
    }

    const currentDir = getDataDir();
    if (cachedSecret && cachedSecretDir === currentDir) {
        return cachedSecret;
    }

    await ensureDataDir();
    const secretFile = getSecretFile();
    try {
        const existing = (await fs.readFile(secretFile, "utf8")).trim();
        if (existing.length >= 32) {
            cachedSecret = existing;
            cachedSecretDir = currentDir;
            return existing;
        }
    } catch {
        // Secret file does not exist yet
    }

    const generated = crypto.randomBytes(32).toString("hex");
    await fs.writeFile(secretFile, generated, { encoding: "utf8", mode: 0o600 });
    cachedSecret = generated;
    cachedSecretDir = currentDir;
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
    await ensureDataDir();
    const usersFile = getUsersFile();
    const tempFile = `${usersFile}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tempFile, JSON.stringify(users, null, 2), "utf8");
    await fs.rename(tempFile, usersFile);
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = writeQueue.then(task, task);
    writeQueue = next.catch(() => {});
    return next;
}

function hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
    const parts = storedHash.split(":");
    if (parts.length !== 2) return false;
    const [salt, originalHex] = parts;
    if (!salt || !originalHex) return false;

    const derived = crypto.scryptSync(password, salt, 64);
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
            result[key] = decodeURIComponent(val);
        }
    }
    return result;
}

function isHttpsRequest(request: Request): boolean {
    try {
        const url = new URL(request.url);
        const forwardedProto = request.headers.get("x-forwarded-proto");
        return url.protocol === "https:" || forwardedProto === "https";
    } catch {
        return false;
    }
}

export async function createSessionCookie(
    user: AuthUser,
    request: Request
): Promise<string> {
    const secret = await getAuthSecret();
    const token = signToken(
        {
            userId: user.id,
            email: user.email,
            name: user.name,
            exp: Date.now() + SESSION_TTL_SECONDS * 1000,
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
    if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
        return "/";
    }
    return rawNext;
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

    return {
        id: payload.userId,
        name: payload.name,
        email: payload.email,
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

    if (cleanName.length < 2) {
        throw new AuthValidationError("Name must be at least 2 characters.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new AuthValidationError("Please enter a valid email address.");
    }
    if (password.length < 6) {
        throw new AuthValidationError(
            "Password must be at least 6 characters long."
        );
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
            passwordHash: hashPassword(password),
            createdAt: new Date().toISOString(),
        };

        users.push(newUser);
        await writeUsers(users);

        return {
            id: newUser.id,
            name: newUser.name,
            email: newUser.email,
        } satisfies AuthUser;
    });

    const cookie = await createSessionCookie(user, request);
    return { user, cookie };
}

export async function loginUser(
    { email, password }: { email: string; password: string },
    request: Request
): Promise<{ user: AuthUser; cookie: string }> {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
        throw new AuthValidationError("Email and password are required.");
    }

    const users = await readUsers();
    const match = users.find((u) => u.email === cleanEmail);

    if (!match || !verifyPassword(password, match.passwordHash)) {
        throw new AuthValidationError("Invalid email or password.", 401);
    }

    const user: AuthUser = {
        id: match.id,
        name: match.name,
        email: match.email,
    };
    const cookie = await createSessionCookie(user, request);
    return { user, cookie };
}

export async function updateUserProfile(
    { userId, name }: { userId: string; name: string },
    request: Request
): Promise<{ user: AuthUser; cookie: string }> {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
        throw new AuthValidationError("Name must be at least 2 characters.");
    }

    const updatedUser = await enqueueWrite(async () => {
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
            id: users[index].id,
            name: users[index].name,
            email: users[index].email,
        } satisfies AuthUser;
    });

    const cookie = await createSessionCookie(updatedUser, request);
    return { user: updatedUser, cookie };
}

export async function changeUserPassword({
    userId,
    currentPassword,
    newPassword,
}: {
    userId: string;
    currentPassword: string;
    newPassword: string;
}): Promise<void> {
    if (!currentPassword) {
        throw new AuthValidationError("Current password is required.");
    }
    if (newPassword.length < 6) {
        throw new AuthValidationError(
            "New password must be at least 6 characters long."
        );
    }

    await enqueueWrite(async () => {
        const users = await readUsers();
        const index = users.findIndex((u) => u.id === userId);
        if (index === -1) {
            throw new AuthValidationError("User account not found.", 404);
        }

        if (!verifyPassword(currentPassword, users[index].passwordHash)) {
            throw new AuthValidationError("Current password is incorrect.", 401);
        }

        users[index] = {
            ...users[index],
            passwordHash: hashPassword(newPassword),
        };
        await writeUsers(users);
    });
}
