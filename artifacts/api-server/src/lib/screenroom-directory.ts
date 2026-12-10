import { clerkClient } from "@clerk/express";
import { logger } from "./logger";

export type ClerkUserSummary = {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  registeredAt: string;
  lastSignInAt: string | null;
  lastActiveAt: string | null;
  activeClerkSessions: number;
};

const PRESENCE_TTL_MS = 60_000;
const recentPresence = new Map<string, number>();

export function recordScreenroomPresence(userId: string, nowMs = Date.now()) {
  recentPresence.set(userId, nowMs);
  if (recentPresence.size > 500) {
    for (const [id, seen] of recentPresence) {
      if (nowMs - seen > PRESENCE_TTL_MS) recentPresence.delete(id);
    }
  }
}

export function getRecentPresenceMap(nowMs = Date.now()): Map<string, number> {
  const active = new Map<string, number>();
  for (const [id, seen] of recentPresence) {
    if (nowMs - seen <= PRESENCE_TTL_MS) active.set(id, seen);
    else recentPresence.delete(id);
  }
  return active;
}

export type ViewerRecord = {
  id: string;
  name: string;
  email: string;
  watermarkId: string;
  active: boolean;
  videoId: string | null;
  videoStatus: string;
  views: number;
  lastViewedAt: Date | string | null;
  createdAt: Date | string;
};

export type LeaseRecord = {
  viewerId: string;
  id: string;
  userId: string;
  heartbeatAt: Date | string;
  expiresAt: Date | string;
};

export type SessionState = "watching" | "signed_in" | "offline";
export type AccessStatus = "admin" | "approved" | "paused" | "pending";

export type EnrichedViewer = ViewerRecord & {
  registered: boolean;
  emailVerified: boolean;
  sessionState: SessionState;
  watchingHeartbeatAt: string | null;
};

export type RegisteredUserEntry = {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  registeredAt: string;
  lastSignInAt: string | null;
  lastActiveAt: string | null;
  accessStatus: AccessStatus;
  viewerId: string | null;
  watermarkId: string | null;
  sessionState: SessionState;
  activeSessionCount: number;
  watchingHeartbeatAt: string | null;
  watchingExpiresAt: string | null;
};

export type ActiveSessionEntry = {
  key: string;
  userId: string | null;
  viewerId: string | null;
  name: string;
  email: string;
  role: "admin" | "viewer";
  state: "watching" | "signed_in";
  hasAccess: boolean;
  activeSessionCount: number;
  lastSeenAt: string | null;
  expiresAt: string | null;
};

const toIso = (value: Date | string | number | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export function extractClerkUserProfile(user: {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  primaryEmailAddressId?: string | null;
  emailAddresses: Array<{ id: string; emailAddress: string; verification?: { status?: string | null } | null }>;
  createdAt: number;
  lastSignInAt?: number | null;
  lastActiveAt?: number | null;
}) {
  const primary =
    user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId) ??
    user.emailAddresses[0];
  const email = primary?.emailAddress.trim().toLowerCase() ?? "";
  const emailVerified = primary?.verification?.status === "verified";
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  const name = fullName || user.username || (email ? email.split("@")[0] : "") || "Viewer";
  return {
    userId: user.id,
    name: name.slice(0, 80),
    email,
    emailVerified,
    registeredAt: toIso(user.createdAt) ?? new Date(0).toISOString(),
    lastSignInAt: toIso(user.lastSignInAt),
    lastActiveAt: toIso(user.lastActiveAt),
  };
}

export function buildAdminDirectory(params: {
  clerkUsers: ClerkUserSummary[];
  viewers: ViewerRecord[];
  activeLeases: LeaseRecord[];
  recentPresence?: Map<string, number>;
  adminEmail?: string | null;
  now?: Date;
}): {
  viewers: EnrichedViewer[];
  registeredUsers: RegisteredUserEntry[];
  activeSessions: ActiveSessionEntry[];
} {
  const nowMs = (params.now ?? new Date()).getTime();
  const normalizedAdmin = params.adminEmail?.trim().toLowerCase() || "";
  const presenceMap = params.recentPresence ?? new Map<string, number>();

  const liveLeases = params.activeLeases.filter((lease) => {
    const exp = new Date(lease.expiresAt).getTime();
    return Number.isFinite(exp) && exp > nowMs;
  });

  const leaseByViewerId = new Map<string, LeaseRecord>();
  const leaseByUserId = new Map<string, LeaseRecord>();
  for (const lease of liveLeases) {
    leaseByViewerId.set(lease.viewerId, lease);
    leaseByUserId.set(lease.userId, lease);
  }

  const viewerByEmail = new Map<string, ViewerRecord>();
  const viewerById = new Map<string, ViewerRecord>();
  for (const viewer of params.viewers) {
    viewerByEmail.set(viewer.email.trim().toLowerCase(), viewer);
    viewerById.set(viewer.id, viewer);
  }

  const clerkByEmail = new Map<string, ClerkUserSummary>();
  for (const user of params.clerkUsers) {
    if (!user.email) continue;
    const key = user.email.trim().toLowerCase();
    const existing = clerkByEmail.get(key);
    if (!existing || (!existing.emailVerified && user.emailVerified)) {
      clerkByEmail.set(key, user);
    }
  }

  const enrichedViewers: EnrichedViewer[] = params.viewers.map((viewer) => {
    const emailKey = viewer.email.trim().toLowerCase();
    const clerkUser = clerkByEmail.get(emailKey);
    const lease = leaseByViewerId.get(viewer.id);
    const hasRecentPresence = clerkUser ? presenceMap.has(clerkUser.userId) : false;
    const sessionState: SessionState = lease
      ? "watching"
      : clerkUser && (clerkUser.activeClerkSessions > 0 || hasRecentPresence)
        ? "signed_in"
        : "offline";
    return {
      ...viewer,
      registered: !!clerkUser,
      emailVerified: !!clerkUser?.emailVerified,
      sessionState,
      watchingHeartbeatAt: lease ? toIso(lease.heartbeatAt) : null,
    };
  });

  const activeSessions: ActiveSessionEntry[] = [];
  const seenLeaseIds = new Set<string>();

  const registeredUsers: RegisteredUserEntry[] = params.clerkUsers.map((user) => {
    const emailKey = user.email.trim().toLowerCase();
    const viewer = emailKey ? viewerByEmail.get(emailKey) : undefined;
    const isAdmin = Boolean(normalizedAdmin && user.emailVerified && emailKey === normalizedAdmin);
    const lease = (viewer ? leaseByViewerId.get(viewer.id) : undefined) ?? leaseByUserId.get(user.userId);
    const presenceTs = presenceMap.get(user.userId);
    const presenceIso = presenceTs ? toIso(presenceTs) : null;
    const effectiveSessionCount = Math.max(user.activeClerkSessions, presenceTs ? 1 : 0);
    const effectiveLastActiveAt =
      presenceIso && (!user.lastActiveAt || new Date(presenceIso).getTime() > new Date(user.lastActiveAt).getTime())
        ? presenceIso
        : user.lastActiveAt;
    const accessStatus: AccessStatus = isAdmin
      ? "admin"
      : viewer
        ? viewer.active
          ? "approved"
          : "paused"
        : "pending";
    const sessionState: SessionState = lease
      ? "watching"
      : effectiveSessionCount > 0
        ? "signed_in"
        : "offline";
    const watchingHeartbeatAt = lease ? toIso(lease.heartbeatAt) : null;
    const watchingExpiresAt = lease ? toIso(lease.expiresAt) : null;

    if (lease) {
      seenLeaseIds.add(lease.id);
      activeSessions.push({
        key: `lease:${lease.id}`,
        userId: user.userId,
        viewerId: viewer?.id ?? lease.viewerId,
        name: viewer?.name ?? user.name,
        email: user.email,
        role: isAdmin ? "admin" : "viewer",
        state: "watching",
        hasAccess: isAdmin || Boolean(viewer?.active),
        activeSessionCount: Math.max(effectiveSessionCount, 1),
        lastSeenAt: watchingHeartbeatAt,
        expiresAt: watchingExpiresAt,
      });
    } else if (effectiveSessionCount > 0) {
      activeSessions.push({
        key: `user:${user.userId}`,
        userId: user.userId,
        viewerId: viewer?.id ?? null,
        name: viewer?.name ?? user.name,
        email: user.email,
        role: isAdmin ? "admin" : "viewer",
        state: "signed_in",
        hasAccess: isAdmin || Boolean(viewer?.active),
        activeSessionCount: effectiveSessionCount,
        lastSeenAt: effectiveLastActiveAt ?? user.lastSignInAt,
        expiresAt: null,
      });
    }

    return {
      userId: user.userId,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      isAdmin,
      registeredAt: user.registeredAt,
      lastSignInAt: user.lastSignInAt,
      lastActiveAt: effectiveLastActiveAt,
      accessStatus,
      viewerId: viewer?.id ?? null,
      watermarkId: viewer?.watermarkId ?? null,
      sessionState,
      activeSessionCount: effectiveSessionCount,
      watchingHeartbeatAt,
      watchingExpiresAt,
    };
  });

  // Include any live playback lease even if the Clerk directory lookup failed or omitted the user.
  for (const lease of liveLeases) {
    if (seenLeaseIds.has(lease.id)) continue;
    const viewer = viewerById.get(lease.viewerId);
    activeSessions.push({
      key: `lease:${lease.id}`,
      userId: lease.userId,
      viewerId: lease.viewerId,
      name: viewer?.name ?? "Viewer",
      email: viewer?.email ?? "",
      role: "viewer",
      state: "watching",
      hasAccess: Boolean(viewer?.active),
      activeSessionCount: 1,
      lastSeenAt: toIso(lease.heartbeatAt),
      expiresAt: toIso(lease.expiresAt),
    });
  }

  activeSessions.sort((a, b) => {
    if (a.state !== b.state) return a.state === "watching" ? -1 : 1;
    const aTime = a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0;
    const bTime = b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0;
    return bTime - aTime;
  });

  return { viewers: enrichedViewers, registeredUsers, activeSessions };
}

type DirectoryCache = {
  fetchedAt: number;
  users: ClerkUserSummary[];
  warning: string | null;
};

const CACHE_TTL_MS = 10_000;
const MAX_CLERK_USERS = 500;
const SESSION_BATCH_SIZE = 10;

let directoryCache: DirectoryCache | null = null;
let inflightFetch: Promise<{ users: ClerkUserSummary[]; warning: string | null }> | null = null;

export function invalidateClerkDirectoryCache() {
  directoryCache = null;
}

async function fetchClerkDirectoryUncached(): Promise<{ users: ClerkUserSummary[]; warning: string | null }> {
  try {
    const rawUsers: Array<Parameters<typeof extractClerkUserProfile>[0]> = [];
    for (let offset = 0; offset < MAX_CLERK_USERS; offset += 100) {
      const page = await clerkClient.users.getUserList({ limit: 100, offset, orderBy: "-created_at" });
      rawUsers.push(...page.data);
      if (page.data.length < 100 || rawUsers.length >= page.totalCount) break;
    }

    const profiles = rawUsers.map(extractClerkUserProfile);
    const activeSessionMap = new Map<string, { count: number; lastActiveAt: string | null }>();

    for (let i = 0; i < profiles.length; i += SESSION_BATCH_SIZE) {
      const batch = profiles.slice(i, i + SESSION_BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map(async (u) => {
          const sessions = await clerkClient.sessions.getSessionList({
            userId: u.userId,
            status: "active",
            limit: 10,
          });
          let latestActive: number | null = null;
          for (const s of sessions.data) {
            if (typeof s.lastActiveAt === "number" && (latestActive === null || s.lastActiveAt > latestActive)) {
              latestActive = s.lastActiveAt;
            }
          }
          return {
            userId: u.userId,
            count: sessions.totalCount ?? sessions.data.length,
            lastActiveAt: toIso(latestActive),
          };
        }),
      );
      for (const item of settled) {
        if (item.status === "fulfilled") {
          activeSessionMap.set(item.value.userId, {
            count: item.value.count,
            lastActiveAt: item.value.lastActiveAt,
          });
        }
      }
    }

    const users: ClerkUserSummary[] = profiles.map((p) => {
      const sess = activeSessionMap.get(p.userId);
      return {
        ...p,
        lastActiveAt: sess?.lastActiveAt ?? p.lastActiveAt,
        activeClerkSessions: sess?.count ?? 0,
      };
    });

    directoryCache = { fetchedAt: Date.now(), users, warning: null };
    return { users, warning: null };
  } catch (err) {
    logger.warn({ err }, "Failed to fetch Clerk user directory for screenroom admin");
    return {
      users: directoryCache?.users ?? [],
      warning: "Could not refresh the registered user directory right now. Active playback sessions are still shown.",
    };
  }
}

export async function fetchClerkDirectory(forceRefresh = false): Promise<{ users: ClerkUserSummary[]; warning: string | null }> {
  if (!forceRefresh && directoryCache && Date.now() - directoryCache.fetchedAt < CACHE_TTL_MS) {
    return { users: directoryCache.users, warning: directoryCache.warning };
  }
  if (!inflightFetch) {
    inflightFetch = fetchClerkDirectoryUncached().finally(() => {
      inflightFetch = null;
    });
  }
  return inflightFetch;
}
