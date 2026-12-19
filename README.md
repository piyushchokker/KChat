# KChat Frontend

**A Next.js portal for K.R. Mangalam University.** Students can chat with the assistant and manage their profile; registrars can manage documents and queries; admins can manage access, prompts, and observability.

[Backend guide](../../backend/KChat_backend/README.md) · [Environment template](.env.example) · [API routes](app/api)

## How the pieces connect

```mermaid
flowchart LR
  Browser --> Next[Next.js pages and /api]
  Next --> Supabase[Supabase Auth and tables]
  Next --> FastAPI[FastAPI chat, sessions, documents]
  FastAPI --> Redis[Redis]
  FastAPI --> Qdrant[Qdrant]
```

Browser API calls use this application's **same-origin `/api` routes**. Next.js checks the signed-in user and forwards chat, session, and document calls to FastAPI. `PYTHON_BACKEND_URL` is a server-side setting; no browser or `NEXT_PUBLIC_*` variable should point directly at FastAPI.

## Quick start on Windows

Use Node.js **20.9 or newer** (required by the installed Next.js version). Start the [backend](../../backend/KChat_backend/README.md) first on port 8000. Then open PowerShell in `frontend/KChat`:

```powershell
npm ci
Copy-Item .env.example .env.local
```

Fill in `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable-or-anon-key>
SUPABASE_SECRET_KEY=<server-only-secret-or-service-role-key>
PYTHON_BACKEND_URL=http://localhost:8000
TRUSTED_EMAIL_DOMAINS=krmangalam.edu.in,krmu.edu.in
```

Those domain values are examples of the university domains this app uses. Set them to the domains your Supabase users actually have. Then run:

```powershell
npm run dev
```

Open **http://localhost:3000**. Keep the backend running in its own terminal. `NEXT_PUBLIC_API_URL` is not needed; browser requests automatically target `/api` on the current frontend origin.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL used by browser auth |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public publishable/anon key; safe for browser use |
| `SUPABASE_SECRET_KEY` | Server-only key for privileged database operations |
| `PYTHON_BACKEND_URL` | FastAPI **origin**, such as `http://localhost:8000`; do not append `/api` |
| `PYTHON_BACKEND_HTTP_ALLOWED_HOSTS` | Exact comma-separated hosts permitted to use HTTP in production; leave unset when using HTTPS |
| `TRUSTED_EMAIL_DOMAINS` | Comma-separated allowlist; required by the auth proxy |
| `NEXT_PUBLIC_SITE_URL` | Canonical frontend origin for production redirects, for example `https://chat.example.edu` |
| `PYTHON_BACKEND_SESSION_URL` | Optional override for the complete backend `/session` URL |
| `REDIS_URL` | Optional Redis-backed frontend rate limits and circuit breaker |

The server also accepts optional `CHAT_RATE_LIMIT_*`, `CHAT_MAX_QUERY_*`, `CHAT_BACKEND_TIMEOUT_MS`, `CHAT_BACKEND_RETRIES`, `CHAT_BACKEND_RETRY_BASE_DELAY_MS`, and `CHAT_BACKEND_CIRCUIT_*` settings. Defaults are defined in [`app/api/chat/route.ts`](app/api/chat/route.ts). `REDIS_DISABLED=true` forces the local in-memory resilience fallback. `NEXT_PUBLIC_DEBUG_REGISTRAR_UPLOAD=true` enables upload payload logging; leave it off for normal use.

In production, use the backend's **HTTPS** origin when it has a public endpoint. For private service networking, set `PYTHON_BACKEND_URL` to its private HTTP URL and add only its exact hostname to `PYTHON_BACKEND_HTTP_ALLOWED_HOSTS` (for example, `backend.railway.internal`). HTTP is rejected for every other production host. Set `NEXT_PUBLIC_SITE_URL` to the frontend's HTTPS origin. Never place `SUPABASE_SECRET_KEY` or provider keys in `NEXT_PUBLIC_*` variables.

## Supabase and access setup

The frontend and backend must use the **same Supabase project**. The backend owns fresh database initialization; see its [database startup guide](../../backend/KChat_backend/README.md#database-startup). The frontend's [`supabase/migrations`](supabase/migrations) mirrors the application SQL migrations. An existing project may need later migrations applied deliberately; startup does not rewrite an existing KChat schema.

Supabase Auth handles sign-in. Application roles and approval live in `public.users`:

| Role | Main area | Access rule |
| --- | --- | --- |
| `student` | `/student/chat` | Active user with `is_allowed=true` and an allowed email domain |
| `registrar` | `/registrar/dashboard` | Role and approval assigned server-side |
| `admin` | `/admin/dashboard` | Role and approval assigned server-side |

Signing in does **not** grant registrar or admin access from an email address or client input. Assign privileged roles through a trusted server-side Supabase operation, then approve the account with `is_allowed=true`. Keep `TRUSTED_EMAIL_DOMAINS` in sync with the users you permit.

## What happens when a student chats

1. `/student/chat` requests a backend-issued session ID. The backend stores session ownership in Redis.
2. The browser posts the question to Next.js `/api/chat` and receives server-sent events.
3. Next.js verifies the student and session, persists the conversation, and forwards the authenticated request to FastAPI.
4. FastAPI checks its semantic cache, routes cache misses, and streams generated tokens. Next.js forwards deltas to the chat UI and saves the final assistant message.

The frontend's document routes also proxy to FastAPI. Registrar upload sends a file and metadata; backend workers extract and index its content. Admins can edit the `query_router` and `cache_admission` prompts at `/admin/agent-prompts` and inspect costs and traces at `/admin/observability`.

## Verify the installation

```powershell
npm run build
npm run lint
npx tsc --noEmit
```

`npm run lint` may report warnings from existing code; it should exit without errors. For a real end-to-end check:

1. Confirm `http://localhost:8000/health/ready` is healthy.
2. Sign in with an approved student account at `http://localhost:3000/student/login`.
3. Open `/student/chat` and send a general question. You should see answer text arrive progressively on a cache miss.
4. Sign in as an approved registrar and upload a supported document. Check that its processing status reaches ready.
5. Sign in as an approved admin and open `/admin/agent-prompts`.

API requests require a valid Supabase session, so a direct unauthenticated `curl` against `/api/chat` should receive 401.

## Deployment

Build with `npm ci && npm run build` and run with `npm run start`. Configure all environment variables on the frontend host. Deploy the [backend](../../backend/KChat_backend/README.md#test-and-deploy) separately, then point `PYTHON_BACKEND_URL` to its HTTPS origin. Supabase Auth redirect URLs must include the frontend's deployed origin and callback route `/auth/callback`.

Do not deploy `.env.local`; set its values in the platform's environment settings. Rotate a server key in Supabase if it has been exposed, update the deployment secret, and restart both services.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `Forbidden origin` | Open the app from its configured frontend origin; check `NEXT_PUBLIC_SITE_URL` in production and avoid mixing `localhost` with `127.0.0.1`. |
| `TRUSTED_EMAIL_DOMAINS is missing` | Set the comma-separated domain allowlist in `.env.local` and restart Next.js. |
| `Unified backend is unavailable` | Start FastAPI, check `/health/ready`, and verify `PYTHON_BACKEND_URL`. |
| `Student access is not enabled` | Check `public.users.role`, `is_allowed`, and the signed-in Supabase user. |
| Chat session expired or inaccessible | Open `/student/chat` to request a fresh backend-issued session. |
| Chat answers arrive all at once | A cache hit returns one complete answer; on a miss, check the backend stream and browser Network response. |

Keep `.env.local`, server keys, database passwords, and bearer tokens out of commits and screenshots.
