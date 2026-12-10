import test from "node:test";
import assert from "node:assert/strict";
import { buildAdminDirectory, type ClerkUserSummary, type LeaseRecord, type ViewerRecord } from "./screenroom-directory";

const now = new Date("2026-12-10T10:00:00Z");

const baseViewer = (overrides: Partial<ViewerRecord>): ViewerRecord => ({
  id: "v-1",
  name: "Alice",
  email: "alice@example.com",
  watermarkId: "0123456789abcdef",
  active: true,
  videoId: null,
  videoStatus: "not_prepared",
  views: 2,
  lastViewedAt: new Date("2026-12-10T09:50:00Z"),
  createdAt: new Date("2026-12-09T10:00:00Z"),
  ...overrides,
});

const baseClerkUser = (overrides: Partial<ClerkUserSummary>): ClerkUserSummary => ({
  userId: "user_1",
  name: "Alice",
  email: "alice@example.com",
  emailVerified: true,
  registeredAt: "2026-12-09T09:00:00.000Z",
  lastSignInAt: "2026-12-10T09:45:00.000Z",
  lastActiveAt: "2026-12-10T09:59:00.000Z",
  activeClerkSessions: 1,
  ...overrides,
});

test("classifies admin, approved, paused, and pending registered users accurately", () => {
  const result = buildAdminDirectory({
    now,
    adminEmail: "admin@example.com",
    viewers: [
      baseViewer({ id: "v-approved", name: "Alice", email: "alice@example.com", active: true }),
      baseViewer({ id: "v-paused", name: "Bob", email: "bob@example.com", active: false }),
      baseViewer({ id: "v-unreg", name: "Invited Only", email: "invited@example.com", active: true }),
    ],
    clerkUsers: [
      baseClerkUser({ userId: "u-admin", name: "Admin", email: "admin@example.com", activeClerkSessions: 1 }),
      baseClerkUser({ userId: "u-alice", name: "Alice", email: "alice@example.com", activeClerkSessions: 1 }),
      baseClerkUser({ userId: "u-bob", name: "Bob", email: "bob@example.com", activeClerkSessions: 0 }),
      baseClerkUser({ userId: "u-carol", name: "Carol", email: "carol@example.com", activeClerkSessions: 1 }),
    ],
    activeLeases: [],
  });

  const byId = new Map(result.registeredUsers.map((u) => [u.userId, u]));
  assert.equal(byId.get("u-admin")?.accessStatus, "admin");
  assert.equal(byId.get("u-alice")?.accessStatus, "approved");
  assert.equal(byId.get("u-bob")?.accessStatus, "paused");
  assert.equal(byId.get("u-carol")?.accessStatus, "pending");

  const viewerById = new Map(result.viewers.map((v) => [v.id, v]));
  assert.equal(viewerById.get("v-approved")?.registered, true);
  assert.equal(viewerById.get("v-unreg")?.registered, false);
  assert.equal(viewerById.get("v-unreg")?.sessionState, "offline");
});

test("tracks watching leases ahead of signed-in sessions and ignores expired leases", () => {
  const activeLease: LeaseRecord = {
    viewerId: "v-alice",
    id: "lease-live",
    userId: "u-alice",
    heartbeatAt: new Date("2026-12-10T09:59:50Z"),
    expiresAt: new Date("2026-12-10T10:01:20Z"),
  };
  const expiredLease: LeaseRecord = {
    viewerId: "v-bob",
    id: "lease-expired",
    userId: "u-bob",
    heartbeatAt: new Date("2026-12-10T09:50:00Z"),
    expiresAt: new Date("2026-12-10T09:51:30Z"),
  };

  const result = buildAdminDirectory({
    now,
    adminEmail: "admin@example.com",
    viewers: [
      baseViewer({ id: "v-alice", name: "Alice", email: "alice@example.com", active: true }),
      baseViewer({ id: "v-bob", name: "Bob", email: "bob@example.com", active: true }),
    ],
    clerkUsers: [
      baseClerkUser({ userId: "u-alice", name: "Alice", email: "alice@example.com", activeClerkSessions: 1 }),
      baseClerkUser({ userId: "u-bob", name: "Bob", email: "bob@example.com", activeClerkSessions: 0 }),
      baseClerkUser({ userId: "u-carol", name: "Carol", email: "carol@example.com", activeClerkSessions: 2, lastActiveAt: "2026-12-10T09:59:55.000Z" }),
    ],
    activeLeases: [activeLease, expiredLease],
  });

  assert.equal(result.activeSessions.length, 2);
  assert.equal(result.activeSessions[0]?.state, "watching");
  assert.equal(result.activeSessions[0]?.userId, "u-alice");
  assert.equal(result.activeSessions[1]?.state, "signed_in");
  assert.equal(result.activeSessions[1]?.userId, "u-carol");
  assert.equal(result.activeSessions[1]?.hasAccess, false);

  const bobViewer = result.viewers.find((v) => v.id === "v-bob");
  assert.equal(bobViewer?.sessionState, "offline");
});

test("marks users with recent request presence as signed in even if Clerk lastSignInAt is null", () => {
  const presence = new Map<string, number>([["u-fresh", now.getTime() - 5000]]);
  const result = buildAdminDirectory({
    now,
    viewers: [],
    clerkUsers: [
      baseClerkUser({
        userId: "u-fresh",
        name: "Fresh Viewer",
        email: "fresh@example.com",
        lastSignInAt: null,
        lastActiveAt: null,
        activeClerkSessions: 0,
      }),
    ],
    activeLeases: [],
    recentPresence: presence,
  });

  assert.equal(result.registeredUsers[0]?.sessionState, "signed_in");
  assert.equal(result.activeSessions.length, 1);
  assert.equal(result.activeSessions[0]?.userId, "u-fresh");
  assert.equal(result.activeSessions[0]?.state, "signed_in");
});

test("preserves live playback leases even if the Clerk directory is empty", () => {
  const result = buildAdminDirectory({
    now,
    viewers: [baseViewer({ id: "v-alice", name: "Alice", email: "alice@example.com", active: true })],
    clerkUsers: [],
    activeLeases: [{
      viewerId: "v-alice",
      id: "lease-live",
      userId: "u-alice",
      heartbeatAt: new Date("2026-12-10T09:59:50Z"),
      expiresAt: new Date("2026-12-10T10:01:20Z"),
    }],
  });

  assert.equal(result.activeSessions.length, 1);
  assert.equal(result.activeSessions[0]?.state, "watching");
  assert.equal(result.activeSessions[0]?.name, "Alice");
});
