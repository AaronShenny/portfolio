---
name: Xplora import boundaries
description: Non-obvious constraints retained when importing the separate private screening product.
---

Xplora Video is an imported private screening product, not a replacement for the
portfolio or a static GitHub Pages feature. Reuse the host authentication tenant
and keep its permissions separate from portfolio inquiry administration.

**Why:** The user requested importing the existing repository at `/xplora/video`;
the source deployment handoff explicitly required preserving the host site,
authentication, database records and private-media boundaries.

**How to apply:** Do not overwrite host configuration with source-project settings,
copy source credentials or silently migrate accounts/media. Preserve the deliberately
plain login and trial limits rather than adding marketing UI or purchasing upgrades.
Provider-dependent playback cannot be called verified without credentials, an
available video and an explicitly invited viewer.
