import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
    index("routes/home.tsx"),
    route("/auth", "routes/auth.tsx"),
    route("/account", "routes/account.tsx"),
    route("/upload", "routes/upload.tsx"),
    route("/resume/:id", "routes/resume.tsx"),
    route("/wipe", "routes/wipe.tsx"),
    route("/api/ai", "routes/api.ai.ts"),
    route(
        "/.well-known/appspecific/com.chrome.devtools.json",
        "routes/chrome-devtools.ts"
    ),
] satisfies RouteConfig;
