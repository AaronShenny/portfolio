# Threat Model

## Project Overview

A pnpm monorepo deployed on Replit (autoscale, public visibility, primary URL `https://extapano.tech`). Components:

- **`artifacts/api-server`** — Express 5 + TypeScript backend (port 5000, served under `/api`). Uses PostgreSQL via Drizzle ORM, Clerk (`@clerk/express`) for authentication, Google Cloud Storage (via Replit object-storage sidecar) for private uploads, VdoCipher for DRM video, and FFmpeg/Tesseract for media processing. This is the only server-side trust boundary and the primary scan target.
- **`artifacts/ews-studio`** — React (Vite) marketing/portfolio SPA (Clerk publishable key only).
- **`artifacts/xplora-video`** — React (Vite) "Screenroom" private-screening SPA that talks to the api-server screenroom routes.
- **`artifacts/mockup-sandbox`** — design canvas, dev-only.

## Assets

- **Customer inquiry records** (`inquiries` table) — name, email, business, project type, budget, free-text details. PII submitted by prospective clients.
- **Screenroom viewer records & access grants** — viewer names, emails, watermark IDs, active/paused status, view counts.
- **Private media uploads** — videos and screenshots stored in private GCS buckets via signed URLs.
- **Application secrets** — `CLERK_SECRET_KEY`, `VDOCIPHER_API_SECRET`, `DATABASE_URL`, object-storage sidecar credentials, `SCREENROOM_ADMIN_EMAIL`.
- **VdoCipher DRM playback credentials (OTP)** — short-lived per-viewer playback tokens with visible watermark annotation.

## Trust Boundaries

- **Browser → api-server** — all client requests. Clerk session cookie establishes identity; every sensitive route must authenticate and authorize server-side.
- **api-server → PostgreSQL** — Drizzle ORM + parameterized `pool.query` throughout (no string-concatenated SQL observed).
- **api-server → Clerk** — identity source of truth; reverse-proxied via `/api/__clerk` in production using `CLERK_SECRET_KEY`.
- **api-server → VdoCipher / GCS sidecar** — outbound, secret-authenticated; `redirect: "error"` and host allowlists applied.
- **Public vs authenticated vs admin** — `POST /api/inquiries` is public; `GET /api/inquiries` is studio-admin only; screenroom routes require Clerk auth plus an "admin" (organizer) vs "viewer" role derived from `SCREENROOM_ADMIN_EMAIL`.

## Scan Anchors

- Production entry points: `artifacts/api-server/src/app.ts`, `src/routes/*` (`inquiries.ts`, `screenroom*.ts`), `src/middlewares/screenroom-auth.ts`, `src/middlewares/clerkProxyMiddleware.ts`.
- Highest-risk areas: authorization/role derivation (`screenroom-auth.ts`, `inquiries.ts`), object-storage signing & ACL (`lib/objectStorage.ts`, `lib/objectAcl.ts`), media download/processing (`lib/screenroom-media.ts`, `lib/watermark.ts`, `lib/screenshot-verification.ts`), VdoCipher (`lib/vdocipher.ts`).
- Public surfaces: `POST /api/inquiries`, `GET /xplora/video/api/screenroom/me`, `GET /api/healthz`.
- Admin surfaces: `GET /api/inquiries`, `/xplora/video/api/screenroom/admin|event|viewers|registrations|provider|uploads|video|verification|extract`.
- Dev-only (ignore unless proven reachable): `artifacts/mockup-sandbox`, Vite client bundles (publishable keys only), `*.test.ts` files.

## Threat Categories

### Spoofing / Improper Authentication

Identity relies on Clerk. The screenroom path (`resolveIdentity`) correctly binds authorization to the **verified primary** email address. However, `GET /api/inquiries` derives studio-admin status from *any* email on the account without checking verification status — a weaker control that can be spoofed by adding the admin's email as an unverified secondary address. Admin/role decisions MUST require a verified, primary (or account-owned verified) email.

### Information Disclosure

Customer inquiry PII and screenroom viewer data must only be returned to properly authorized admins and to the owning viewer. CORS is configured to reflect any origin with credentials (`cors({ credentials: true, origin: true })`); authenticated GET responses must not be readable cross-origin. Error responses deliberately avoid leaking FFmpeg/provider diagnostics — preserve this.

### Elevation of Privilege

Role separation (organizer/admin vs viewer) is enforced server-side via `screenroomAdmin`. Object-level authorization for uploads is scoped by `ownerId`. Keep authorization checks bound to verified identity and never to client-supplied or unverified attributes.

### Denial of Service

`POST /api/inquiries` is unauthenticated and unthrottled; media processing endpoints are admin-only and serialized. Public write endpoints should be rate-limited.
