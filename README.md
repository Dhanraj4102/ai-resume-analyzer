# Resumind — AI Resume Analyzer

An AI-powered ATS resume analyzer, actionable solution generator, and full resume rewriter built with **React Router v7**, **Tailwind CSS v4**, **pdfjs-dist**, and per-user isolated **IndexedDB** storage.

## Architecture

- **Built-in Account System**: Email/password registration, login, logout, and account management ([auth.server.ts](app/lib/auth.server.ts), [auth.tsx](app/routes/auth.tsx), [account.tsx](app/routes/account.tsx)) with salted `scrypt` password hashes in `.data/users.json` and signed `HttpOnly` session cookies.
- **Per-User Local Storage & Backup (`IndexedDB`)**: Resumes, PDFs, compressed WebP previews, AI feedback, and drafts are stored privately per user in the browser ([storage.ts](app/lib/storage.ts)), with full JSON backup export/restore in [wipe.tsx](app/routes/wipe.tsx).
- **Single-Pass Client PDF Processing**: Extracts text across all PDF pages and renders compressed WebP previews locally using `pdfjs-dist` ([pdf2img.ts](app/lib/pdf2img.ts)).
- **Multi-Provider Free AI Backend with Automatic Fallback**: Server route `/api/ai` ([api.ai.ts](app/routes/api.ai.ts), [ai.server.ts](app/lib/ai.server.ts)) supports:
  - **Google Gemini Free Tier** (`gemini-3.5-flash-lite`)
  - **Groq Free Tier** (`llama-3.3-70b-versatile`)
  - **Local Ollama** (`qwen2.5:7b` — 100% free & offline)
- **Interactive Fix & Rewrite Loop**: Apply individual AI solutions directly into your draft, compare against original resume text, re-score your edited draft (Before vs. After), and export as Markdown or print-ready PDF.

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure a Free AI Provider
Copy `.env.example` to `.env` and set one (or more, for automatic fallback) of the following:

- **Option A — Google Gemini (Free Tier, Recommended):**
  Get a free API key from [Google AI Studio](https://aistudio.google.com/apikey):
  ```env
  AI_PROVIDER=gemini
  GEMINI_API_KEY=your_key_here
  GEMINI_MODEL=gemini-3.5-flash-lite
  ```
- **Option B — Groq (Free Tier):**
  Get a free API key from [Groq Console](https://console.groq.com/keys):
  ```env
  AI_PROVIDER=groq
  GROQ_API_KEY=your_key_here
  GROQ_MODEL=llama-3.3-70b-versatile
  ```
- **Option C — Local Ollama (100% Free & Offline):**
  ```bash
  ollama pull qwen2.5:7b
  ```
  ```env
  AI_PROVIDER=ollama
  OLLAMA_BASE_URL=http://localhost:11434
  OLLAMA_MODEL=qwen2.5:7b
  ```

### 3. Run Development Server
```bash
npm run dev
```

Open `http://localhost:5173`.

## Testing & Production Build
```bash
npm test
npm run typecheck
npm run build
npm run start
```

## Deploying to Vercel / Serverless

Because Vercel's deployment filesystem (`/var/task`) is read-only:
1. Set `AUTH_SECRET` (32+ random characters) and your AI key (`GEMINI_API_KEY` or `GROQ_API_KEY`) in **Project Settings → Environment Variables**.
2. Connect **Upstash Redis** (or set `KV_REST_API_URL` & `KV_REST_API_TOKEN` / `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`) for persistent user accounts across serverless instances. Without KV configured, auth falls back to `/tmp`, which is ephemeral per serverless instance.
