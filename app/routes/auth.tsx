import { useState } from "react";
import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import type { Route } from "./+types/auth";
import {
  AuthValidationError,
  createLogoutCookie,
  getSafeRedirectPath,
  getSessionUser,
  loginUser,
  registerUser,
} from "~/lib/auth.server";
import { extractErrorMessage } from "~/lib/utils";

export const meta = () => [
  { title: "Resumind | Sign In" },
  {
    name: "description",
    content: "Sign in or create an account to manage your resume reviews",
  },
];

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const next = getSafeRedirectPath(url.searchParams.get("next"));
  const user = await getSessionUser(request);

  if (user) {
    throw redirect(next);
  }

  return { next };
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "login");

  if (intent === "logout") {
    return redirect("/auth", {
      headers: {
        "Set-Cookie": createLogoutCookie(request),
      },
    });
  }

  const next = getSafeRedirectPath(
    (formData.get("next") as string | null) || null
  );
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  const name = String(formData.get("name") || "");

  try {
    const result =
      intent === "register"
        ? await registerUser({ name, email, password }, request)
        : await loginUser({ email, password }, request);

    return redirect(next, {
      headers: {
        "Set-Cookie": result.cookie,
      },
    });
  } catch (err) {
    const status = err instanceof AuthValidationError ? err.status : 500;
    return Response.json(
      {
        error: extractErrorMessage(err),
        intent: intent === "register" ? "register" : "login",
        email,
        name,
      },
      { status }
    );
  }
}

const Auth = () => {
  const { next } = useLoaderData<typeof loader>();
  const actionData = useActionData<{
    error?: string;
    intent?: "login" | "register";
    email?: string;
    name?: string;
  }>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const [mode, setMode] = useState<"login" | "register">(
    actionData?.intent === "register" ? "register" : "login"
  );
  const [showPassword, setShowPassword] = useState(false);

  const isRegister = mode === "register";

  return (
    <main className="!pt-0 bg-[url('/images/bg-auth.svg')] bg-cover bg-center min-h-screen flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md flex flex-col items-center gap-6">
        <div className="text-center flex flex-col items-center gap-2">
          <p className="text-3xl sm:text-4xl font-bold text-gradient tracking-tight">
            RESUMIND
          </p>
          <p className="text-sm sm:text-base text-dark-200">
            {isRegister
              ? "Create your private workspace to analyze and improve resumes"
              : "Sign in to view your resume reviews and AI drafts"}
          </p>
        </div>

        <div className="w-full gradient-border shadow-sm">
          <div className="bg-white rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
            <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-full w-full">
              <button
                type="button"
                onClick={() => setMode("login")}
                className={`flex-1 py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  !isRegister
                    ? "primary-gradient text-white shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode("register")}
                className={`flex-1 py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  isRegister
                    ? "primary-gradient text-white shadow-sm"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                Create Account
              </button>
            </div>

            {actionData?.error && (
              <div
                role="alert"
                className="w-full rounded-2xl bg-badge-red text-badge-red-text px-4 py-3 text-xs sm:text-sm font-medium"
              >
                {actionData.error}
              </div>
            )}

            <Form method="post">
              <input type="hidden" name="intent" value={mode} />
              <input type="hidden" name="next" value={next} />

              {isRegister && (
                <div className="form-div">
                  <label htmlFor="auth-name">Full Name</label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    required
                    minLength={2}
                    autoComplete="name"
                    defaultValue={actionData?.name || ""}
                    placeholder="e.g. Jane Doe"
                  />
                </div>
              )}

              <div className="form-div">
                <label htmlFor="auth-email">Email Address</label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  defaultValue={actionData?.email || ""}
                  placeholder="you@example.com"
                />
              </div>

              <div className="form-div">
                <div className="flex items-center justify-between w-full">
                  <label htmlFor="auth-password">Password</label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-xs font-medium text-[#606beb] hover:underline cursor-pointer"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  placeholder={
                    isRegister ? "At least 6 characters" : "Enter your password"
                  }
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="primary-button text-base sm:text-lg py-3 disabled:opacity-60"
              >
                {isSubmitting
                  ? isRegister
                    ? "Creating account..."
                    : "Signing in..."
                  : isRegister
                    ? "Create Account"
                    : "Sign In"}
              </button>
            </Form>
          </div>
        </div>
      </div>
    </main>
  );
};

export default Auth;
