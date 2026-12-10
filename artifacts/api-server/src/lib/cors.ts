const DEFAULT_ALLOWED_ORIGINS = [
  "https://extapano.tech",
  "https://www.extapano.tech",
  "https://ews-studio-website.replit.app",
];

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "*") {
    return null;
  }

  try {
    const candidate = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildAllowedOrigins(
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const origins = new Set<string>(DEFAULT_ALLOWED_ORIGINS);

  const configured = (env.ALLOWED_ORIGINS ?? "").split(",");
  for (const entry of configured) {
    const normalized = normalizeOrigin(entry);
    if (normalized) {
      origins.add(normalized);
    }
  }

  const replitHosts = [
    ...(env.REPLIT_DOMAINS ?? "").split(","),
    env.REPLIT_DEV_DOMAIN ?? "",
  ];
  for (const host of replitHosts) {
    const trimmed = host.trim();
    if (!trimmed) continue;
    const normalized = normalizeOrigin(trimmed);
    if (normalized) {
      origins.add(normalized);
    }
  }

  return origins;
}

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  if (!origin) {
    return false;
  }
  return allowedOrigins.has(origin);
}
