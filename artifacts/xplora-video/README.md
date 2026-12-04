# Xplora Video / Screenroom

Imported from https://github.com/AaronShenny/xplora-drm. The source project's
`replit.md` and `DEPLOYMENT.md` were reviewed before integrating it.

## Host integration

- Private screening UI: `/xplora/video/`, including nested admin and viewer routes.
- API: `/xplora/video/api/screenroom/*`, served by the existing API server.
- Authentication: the host's existing managed Clerk tenant and `/api/__clerk` proxy.
- Existing portfolio, studio, Recordly pages and inquiry data are retained.
- This is a server-backed application, not part of the static GitHub Pages export.

## Required configuration

- `VDOCIPHER_API_SECRET`: add securely using the workspace Secrets form.
- `SCREENROOM_ADMIN_EMAIL`: organizer email carried over from the source configuration;
  only a verified account matching this value receives organizer access.
- The host database and private App Storage are used. Do not copy users, credentials,
  database records or private videos from the source project without explicit approval.
- `ffmpeg` and `tesseract` are required system packages; `sharp` is a runtime dependency.

Publishing through Replit applies the new tables alongside the existing host schema.
Do not use destructive schema push flags or run workspace migrations against production.

## Preserved operating limits

The source uses one shared DRM video, at most ten email-based viewer grants, and a
conservative four-video provider trial limit. Playback uses a server-issued visible
name and viewer ID watermark. Recording prevention, invisible tracing and immediate
provider license revocation are not guaranteed. No provider upgrades are automatic.

Video processing runs in-process. Restarts or autoscale shutdowns interrupt jobs;
stale jobs recover as failures after their heartbeat expires. For long processing,
keep the process running or plan a separate durable worker before relying on it.
Private uploads and verification images must never be exposed as public assets.

## Checks

```sh
pnpm --filter @workspace/api-spec run codegen
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/xplora-video run typecheck
pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/screenroom-access.test.ts ../artifacts/api-server/src/lib/screenroom-content.test.ts ../artifacts/api-server/src/lib/screenshot-verification.test.ts
```

Real DRM playback requires the provider secret, an available provider video and an
active viewer grant. A successful login alone does not grant viewing access.
