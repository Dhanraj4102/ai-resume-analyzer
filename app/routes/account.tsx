import { useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { Route } from "./+types/account";
import Navbar from "~/components/Navbar";
import { testAIProviderConnection } from "~/lib/ai.server";
import {
  AuthValidationError,
  changeUserPassword,
  createSessionCookie,
  requireSessionUser,
  updateUserProfile,
} from "~/lib/auth.server";
import {
  canManageEnvSettings,
  getMaskedAISettings,
  updateEnvSettings,
  validateModelName,
  validateOllamaBaseUrl,
} from "~/lib/env.server";
import { extractErrorMessage } from "~/lib/utils";
import { DEFAULT_AI_MODELS } from "../../constants";

export const meta = () => [
  { title: "Resumind | Account & AI Settings" },
  { name: "description", content: "Manage your profile, password, and AI provider settings" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireSessionUser(request);
  const aiSettings = getMaskedAISettings();
  const canEditAISettings = canManageEnvSettings(request);
  return { user, aiSettings, canEditAISettings };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireSessionUser(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  try {
    if (intent === "update-profile") {
      const name = String(formData.get("name") || "");
      const { cookie } = await updateUserProfile({ userId: user.id, name }, request);
      return Response.json(
        {
          ok: true,
          section: "profile",
          message: "Display name updated successfully.",
        },
        {
          headers: {
            "Set-Cookie": cookie,
          },
        }
      );
    }

    if (intent === "change-password") {
      const currentPassword = String(formData.get("currentPassword") || "");
      const newPassword = String(formData.get("newPassword") || "");
      const confirmPassword = String(formData.get("confirmPassword") || "");

      if (newPassword !== confirmPassword) {
        throw new AuthValidationError("New passwords do not match.");
      }

      const { user: updatedUser, tokenVersion } = await changeUserPassword({
        userId: user.id,
        currentPassword,
        newPassword,
      });
      const cookie = await createSessionCookie(
        updatedUser,
        request,
        tokenVersion
      );

      return Response.json(
        {
          ok: true,
          section: "password",
          message: "Password updated successfully.",
        },
        {
          headers: {
            "Set-Cookie": cookie,
          },
        }
      );
    }

    if (intent === "save-ai-settings") {
      if (!canManageEnvSettings(request)) {
        throw new AuthValidationError(
          "Server AI settings are managed by environment variables in this deployment.",
          403
        );
      }

      const providerRaw = String(formData.get("aiProvider") || "gemini").trim();
      const provider =
        providerRaw === "groq" || providerRaw === "ollama" ? providerRaw : "gemini";

      const updates: Record<string, string> = {
        AI_PROVIDER: provider,
        GEMINI_MODEL: validateModelName(
          String(formData.get("geminiModel") || "").trim() ||
            DEFAULT_AI_MODELS.gemini,
          "GEMINI_MODEL"
        ),
        GROQ_MODEL: validateModelName(
          String(formData.get("groqModel") || "").trim() ||
            DEFAULT_AI_MODELS.groq,
          "GROQ_MODEL"
        ),
        OLLAMA_BASE_URL: validateOllamaBaseUrl(
          String(formData.get("ollamaBaseUrl") || "").trim() ||
            "http://localhost:11434"
        ),
        OLLAMA_MODEL: validateModelName(
          String(formData.get("ollamaModel") || "").trim() ||
            DEFAULT_AI_MODELS.ollama,
          "OLLAMA_MODEL"
        ),
      };

      const geminiKeyInput = String(formData.get("geminiApiKey") || "").trim();
      if (formData.get("clearGeminiKey") === "on") {
        updates.GEMINI_API_KEY = "";
      } else if (geminiKeyInput) {
        updates.GEMINI_API_KEY = geminiKeyInput;
      }

      const groqKeyInput = String(formData.get("groqApiKey") || "").trim();
      if (formData.get("clearGroqKey") === "on") {
        updates.GROQ_API_KEY = "";
      } else if (groqKeyInput) {
        updates.GROQ_API_KEY = groqKeyInput;
      }

      await updateEnvSettings(updates);

      return Response.json({
        ok: true,
        section: "ai",
        message: `Saved to .env! Active provider is now ${provider.toUpperCase()}.`,
      });
    }

    if (intent === "test-ai-connection") {
      const result = await testAIProviderConnection();
      return Response.json({
        ok: true,
        section: "ai",
        message: `Connected to ${result.provider.toUpperCase()} (${result.model}) in ${result.latencyMs}ms.`,
      });
    }

    return Response.json(
      { ok: false, section: "profile", error: "Unsupported action." },
      { status: 400 }
    );
  } catch (err) {
    const status = err instanceof AuthValidationError ? err.status : 500;
    const section =
      intent === "change-password"
        ? "password"
        : intent === "save-ai-settings" || intent === "test-ai-connection"
          ? "ai"
          : "profile";
    return Response.json(
      {
        ok: false,
        section,
        error: extractErrorMessage(err),
      },
      { status }
    );
  }
}

const Account = () => {
  const { user, aiSettings, canEditAISettings } = useLoaderData<typeof loader>();
  const actionData = useActionData<{
    ok?: boolean;
    section?: "profile" | "password" | "ai";
    message?: string;
    error?: string;
  }>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const [selectedProvider, setSelectedProvider] = useState(aiSettings.provider);
  const passwordFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    setSelectedProvider(aiSettings.provider);
  }, [aiSettings.provider]);

  useEffect(() => {
    if (actionData?.ok && actionData.section === "password") {
      passwordFormRef.current?.reset();
    }
  }, [actionData]);

  return (
    <main className="bg-[url('/images/bg-main.svg')] bg-cover bg-top">
      <Navbar />
      <section className="main-section">
        <div className="page-heading">
          <h1>Account & AI Settings</h1>
          <h2>
            Configure your free AI provider keys in .env or manage your profile.
          </h2>
        </div>

        <div className="w-full max-w-2xl flex flex-col gap-6">
          <div id="ai-settings" className="gradient-border">
            <div className="bg-white rounded-2xl p-5 sm:p-8 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-4">
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-gray-900">
                    AI Provider Configuration (.env)
                  </h3>
                  <p className="text-xs sm:text-sm text-gray-500">
                    Keys are saved securely to your local .env file and never shown again in full.
                  </p>
                </div>
                <Link
                  to="/upload"
                  prefetch="intent"
                  className="back-button text-xs sm:text-sm font-medium"
                >
                  Go to Upload
                </Link>
              </div>

              {actionData?.section === "ai" && actionData.error && (
                <div className="rounded-xl bg-badge-red text-badge-red-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  {actionData.error}
                </div>
              )}

              {actionData?.section === "ai" && actionData.ok && (
                <div className="rounded-xl bg-badge-green text-badge-green-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  {actionData.message}
                </div>
              )}

              {!canEditAISettings && (
                <div className="rounded-xl bg-badge-yellow text-badge-yellow-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  Editing server .env keys is disabled in hosted production mode unless{" "}
                  <code>RESUMIND_ALLOW_ENV_UI=true</code> is enabled.
                </div>
              )}

              <Form method="post">
                <input type="hidden" name="intent" value="save-ai-settings" />

                <div className="form-div">
                  <label htmlFor="ai-provider">Primary AI Provider</label>
                  <select
                    id="ai-provider"
                    name="aiProvider"
                    value={selectedProvider}
                    onChange={(e) =>
                      setSelectedProvider(
                        e.target.value as "gemini" | "groq" | "ollama"
                      )
                    }
                    className="w-full p-3.5 text-sm sm:text-base rounded-2xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#8e98ff]/40 cursor-pointer"
                  >
                    <option value="gemini">
                      Google Gemini (Free Tier — Recommended)
                    </option>
                    <option value="groq">Groq (Free Tier — Fast Llama 3.3)</option>
                    <option value="ollama">Local Ollama (100% Free & Offline)</option>
                  </select>
                </div>

                <div className="w-full rounded-2xl bg-gray-50 border border-gray-100 p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-gray-900">
                      Google Gemini
                    </span>
                    <span
                      className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${
                        aiSettings.hasGeminiKey
                          ? "bg-badge-green text-badge-green-text"
                          : "bg-badge-yellow text-badge-yellow-text"
                      }`}
                    >
                      {aiSettings.hasGeminiKey
                        ? `Configured (${aiSettings.geminiKeyPreview})`
                        : "Key not set"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                    <div className="form-div">
                      <label htmlFor="gemini-api-key">
                        GEMINI_API_KEY{" "}
                        <a
                          href="https://aistudio.google.com/apikey"
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#606beb] hover:underline font-normal"
                        >
                          (Get free key)
                        </a>
                      </label>
                      <input
                        id="gemini-api-key"
                        name="geminiApiKey"
                        type="password"
                        autoComplete="off"
                        placeholder={
                          aiSettings.hasGeminiKey
                            ? "Leave blank to keep existing key"
                            : "Paste your Gemini API key..."
                        }
                        className="!p-3 !text-sm !shadow-none border border-gray-200"
                      />
                    </div>
                    <div className="form-div">
                      <label htmlFor="gemini-model">GEMINI_MODEL</label>
                      <input
                        id="gemini-model"
                        name="geminiModel"
                        type="text"
                        defaultValue={aiSettings.geminiModel}
                        className="!p-3 !text-sm !shadow-none border border-gray-200"
                      />
                    </div>
                  </div>
                  {aiSettings.hasGeminiKey && (
                    <label className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                      <input
                        type="checkbox"
                        name="clearGeminiKey"
                        className="!w-auto !p-0 !shadow-none"
                      />
                      <span>Remove saved Gemini key</span>
                    </label>
                  )}
                </div>

                <div className="w-full rounded-2xl bg-gray-50 border border-gray-100 p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-gray-900">
                      Groq (Also used as automatic fallback if configured)
                    </span>
                    <span
                      className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${
                        aiSettings.hasGroqKey
                          ? "bg-badge-green text-badge-green-text"
                          : "bg-gray-200 text-gray-600"
                      }`}
                    >
                      {aiSettings.hasGroqKey
                        ? `Configured (${aiSettings.groqKeyPreview})`
                        : "Optional"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                    <div className="form-div">
                      <label htmlFor="groq-api-key">
                        GROQ_API_KEY{" "}
                        <a
                          href="https://console.groq.com/keys"
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#606beb] hover:underline font-normal"
                        >
                          (Get free key)
                        </a>
                      </label>
                      <input
                        id="groq-api-key"
                        name="groqApiKey"
                        type="password"
                        autoComplete="off"
                        placeholder={
                          aiSettings.hasGroqKey
                            ? "Leave blank to keep existing key"
                            : "Paste your Groq API key..."
                        }
                        className="!p-3 !text-sm !shadow-none border border-gray-200"
                      />
                    </div>
                    <div className="form-div">
                      <label htmlFor="groq-model">GROQ_MODEL</label>
                      <input
                        id="groq-model"
                        name="groqModel"
                        type="text"
                        defaultValue={aiSettings.groqModel}
                        className="!p-3 !text-sm !shadow-none border border-gray-200"
                      />
                    </div>
                  </div>
                  {aiSettings.hasGroqKey && (
                    <label className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                      <input
                        type="checkbox"
                        name="clearGroqKey"
                        className="!w-auto !p-0 !shadow-none"
                      />
                      <span>Remove saved Groq key</span>
                    </label>
                  )}
                </div>

                <div className="w-full rounded-2xl bg-gray-50 border border-gray-100 p-4 flex flex-col gap-3">
                  <span className="text-sm font-semibold text-gray-900">
                    Local Ollama (Offline)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                    <div className="form-div">
                      <label htmlFor="ollama-url">OLLAMA_BASE_URL</label>
                      <input
                        id="ollama-url"
                        name="ollamaBaseUrl"
                        type="text"
                        defaultValue={aiSettings.ollamaBaseUrl}
                        className="!p-3 !text-sm !shadow-none border border-gray-200"
                      />
                    </div>
                    <div className="form-div">
                      <label htmlFor="ollama-model">OLLAMA_MODEL</label>
                      <input
                        id="ollama-model"
                        name="ollamaModel"
                        type="text"
                        defaultValue={aiSettings.ollamaModel}
                        className="!p-3 !text-sm !shadow-none border border-gray-200"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={isSubmitting || !canEditAISettings}
                    className="primary-button !w-fit px-6 py-2.5 text-sm font-semibold disabled:opacity-60"
                  >
                    Save AI Settings to .env
                  </button>
                </div>
              </Form>

              <Form
                method="post"
                className="!w-fit !flex-row !items-center !gap-0"
              >
                <input type="hidden" name="intent" value="test-ai-connection" />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-full bg-indigo-50 text-[#4957eb] hover:bg-indigo-100 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-60 transition-colors"
                >
                  Test Active AI Connection
                </button>
              </Form>
            </div>
          </div>

          <div className="gradient-border">
            <div className="bg-white rounded-2xl p-5 sm:p-8 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-4">
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-gray-900">
                    Profile Details
                  </h3>
                  <p className="text-xs sm:text-sm text-gray-500">
                    Signed in as{" "}
                    <span className="font-medium text-gray-700">{user.email}</span>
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

              {actionData?.section === "profile" && actionData.error && (
                <div className="rounded-xl bg-badge-red text-badge-red-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  {actionData.error}
                </div>
              )}

              {actionData?.section === "profile" && actionData.ok && (
                <div className="rounded-xl bg-badge-green text-badge-green-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  {actionData.message}
                </div>
              )}

              <Form method="post">
                <input type="hidden" name="intent" value="update-profile" />
                <div className="form-div">
                  <label htmlFor="profile-name">Display Name</label>
                  <input
                    id="profile-name"
                    name="name"
                    type="text"
                    required
                    minLength={2}
                    defaultValue={user.name}
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="primary-button !w-fit px-6 py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  Save Display Name
                </button>
              </Form>
            </div>
          </div>

          <div className="gradient-border">
            <div className="bg-white rounded-2xl p-5 sm:p-8 flex flex-col gap-5">
              <div className="border-b border-gray-100 pb-3">
                <h3 className="text-lg sm:text-xl font-bold text-gray-900">
                  Change Password
                </h3>
                <p className="text-xs sm:text-sm text-gray-500">
                  Use a password of at least 6 characters.
                </p>
              </div>

              {actionData?.section === "password" && actionData.error && (
                <div className="rounded-xl bg-badge-red text-badge-red-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  {actionData.error}
                </div>
              )}

              {actionData?.section === "password" && actionData.ok && (
                <div className="rounded-xl bg-badge-green text-badge-green-text px-4 py-2.5 text-xs sm:text-sm font-medium">
                  {actionData.message}
                </div>
              )}

              <Form method="post" ref={passwordFormRef}>
                <input type="hidden" name="intent" value="change-password" />
                <div className="form-div">
                  <label htmlFor="current-password">Current Password</label>
                  <input
                    id="current-password"
                    name="currentPassword"
                    type="password"
                    required
                    autoComplete="current-password"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
                  <div className="form-div">
                    <label htmlFor="new-password">New Password</label>
                    <input
                      id="new-password"
                      name="newPassword"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                    />
                  </div>
                  <div className="form-div">
                    <label htmlFor="confirm-password">Confirm Password</label>
                    <input
                      id="confirm-password"
                      name="confirmPassword"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="primary-button !w-fit px-6 py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  Update Password
                </button>
              </Form>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
};

export default Account;
