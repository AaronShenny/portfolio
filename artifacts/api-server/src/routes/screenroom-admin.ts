import { Router, type IRouter } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { clerkClient } from "@clerk/express";
import { eq, inArray } from "drizzle-orm";
import { db, screeningEvents, screeningJobs, screeningUploads, screeningViewers, screeningLeases, screeningMarks } from "@workspace/db";
import {
  GetScreenroomAdminResponse, UpdateScreenroomEventBody, UpdateScreenroomEventResponse,
  CreateScreenroomViewerBody, CreateScreenroomViewerResponse, UpdateScreenroomViewerBody,
  UpdateScreenroomViewerResponse, RequestScreenroomUploadBody, RequestScreenroomUploadResponse,
  CheckScreenroomProviderResponse,
  UpdateScreenroomProviderSecretBody, UpdateScreenroomProviderSecretResponse,
  UpdateScreenroomViewerParams, DeleteScreenroomViewerParams,
  ApproveScreenroomRegistrationParams, ApproveScreenroomRegistrationResponse,
} from "@workspace/api-zod";
import { identityOf, screenroomAdmin } from "../middlewares/screenroom-auth";
import { audit, dashboardData, getEvent } from "../lib/screenroom-store";
import {
  buildAdminDirectory,
  extractClerkUserProfile,
  fetchClerkDirectory,
  getRecentPresenceMap,
  invalidateClerkDirectoryCache,
} from "../lib/screenroom-directory";
import { encryptProviderSecret } from "../lib/screenroom-secrets";
import { getProviderStatusSnapshot, invalidateProviderSecretCache, refreshProvider } from "../lib/vdocipher";
import { storage, removeUpload } from "../lib/screenroom-media";
import { normalizeRulebookUrl } from "../lib/screenroom-content";

const router: IRouter = Router();
router.use(["/admin", "/event", "/viewers", "/registrations", "/provider", "/uploads", "/prepare"], screenroomAdmin);
const normalized = (value: unknown) => JSON.parse(JSON.stringify(value));
router.get("/admin", async (req, res): Promise<void> => {
  const forceRefresh = req.query.refresh === "1";
  const [data, directory, provider] = await Promise.all([
    dashboardData(),
    fetchClerkDirectory(forceRefresh),
    getProviderStatusSnapshot(),
  ]);
  const { viewers, registeredUsers, activeSessions } = buildAdminDirectory({
    clerkUsers: directory.users,
    viewers: data.viewers,
    activeLeases: data.activeLeases,
    recentPresence: getRecentPresenceMap(),
    adminEmail: process.env.SCREENROOM_ADMIN_EMAIL,
  });
  const { providerSecretEncrypted: _omitSecret, ...safeEvent } = data.event;
  res.json(GetScreenroomAdminResponse.parse(normalized({
    event: safeEvent,
    viewers,
    registeredUsers,
    activeSessions,
    directoryWarning: directory.warning,
    activity: data.activity,
    jobs: data.jobs,
    provider,
    trialCopyLimit: 4,
    watermarkStatus: "One shared DRM video with a different visible name and viewer ID for each authorized viewer. Hidden watermarking is not used.",
  })));
});
router.patch("/event", async (req, res): Promise<void> => {
  const input = UpdateScreenroomEventBody.parse(req.body);
  let rulebookUrl: string | undefined;
  try {
    if (input.rulebookUrl !== undefined) rulebookUrl = normalizeRulebookUrl(input.rulebookUrl);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message }); return;
  }
  await getEvent();
  // Legacy scheduling fields remain in the contract for compatibility, not authorization.
  const [event] = await db.update(screeningEvents).set({
    title: input.title, description: input.description, visibleWatermark: true,
    ...(rulebookUrl === undefined ? {} : { rulebookUrl }),
    ...(input.seatLimit === undefined ? {} : { seatLimit: input.seatLimit }),
    startsAt: null, endsAt: null, status: "open",
  }).where(eq(screeningEvents.id, "event")).returning();
  if (!event) { res.status(409).json({ error: "The video changed while saving. Refresh and try again." }); return; }
  await audit(`Video settings updated (seat limit: ${event.seatLimit}). Active viewer permissions control access; no viewing schedule is enforced.`);
  res.json(UpdateScreenroomEventResponse.parse(normalized(event)));
});
router.post("/viewers", async (req, res): Promise<void> => {
  const input = CreateScreenroomViewerBody.parse(req.body);
  const [event, viewers] = await Promise.all([
    getEvent(),
    db.select({ id: screeningViewers.id }).from(screeningViewers),
  ]);
  const seatLimit = event.seatLimit ?? 20;
  if (viewers.length >= seatLimit) {
    res.status(409).json({ error: `This event is limited to ${seatLimit} viewer seats. Increase the seat limit in admin settings to add more.` });
    return;
  }
  try {
    const viewer = await db.transaction(async (tx) => {
      const [record] = await tx.insert(screeningViewers).values({
        id: randomUUID(), name: input.name.trim(), email: input.email.trim().toLowerCase(), watermarkId: randomBytes(8).toString("hex"),
      }).returning();
      await tx.insert(screeningMarks).values({ watermarkId: record!.watermarkId, viewerName: record!.name });
      return record!;
    });
    await audit(`Viewer access added for ${viewer!.name}. Share the viewing link manually; no invitation email was sent.`);
    invalidateClerkDirectoryCache();
    res.status(201).json(CreateScreenroomViewerResponse.parse(normalized(viewer)));
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === "23505") {
      res.status(409).json({ error: "A viewer with that email already exists." }); return;
    }
    throw err;
  }
});
router.post("/registrations/:userId/approve", async (req, res): Promise<void> => {
  const { userId } = ApproveScreenroomRegistrationParams.parse(req.params);
  let clerkUser;
  try {
    clerkUser = await clerkClient.users.getUser(userId);
  } catch {
    res.status(404).json({ error: "Registered account not found." }); return;
  }
  const profile = extractClerkUserProfile(clerkUser);
  if (!profile.email) {
    res.status(400).json({ error: "This account does not have an email address yet." }); return;
  }
  const [existing] = await db.select().from(screeningViewers).where(eq(screeningViewers.email, profile.email));
  if (existing) {
    if (existing.active) {
      res.json(ApproveScreenroomRegistrationResponse.parse(normalized(existing))); return;
    }
    const [restored] = await db.update(screeningViewers).set({ active: true }).where(eq(screeningViewers.id, existing.id)).returning();
    if (!restored) { res.status(404).json({ error: "Viewer not found." }); return; }
    await audit(`Approved and restored access for ${restored.name}.`);
    invalidateClerkDirectoryCache();
    res.json(ApproveScreenroomRegistrationResponse.parse(normalized(restored)));
    return;
  }
  const [event, viewers] = await Promise.all([
    getEvent(),
    db.select({ id: screeningViewers.id }).from(screeningViewers),
  ]);
  const seatLimit = event.seatLimit ?? 20;
  if (viewers.length >= seatLimit) {
    res.status(409).json({ error: `This event is limited to ${seatLimit} viewer seats. Increase the seat limit in admin settings to add more.` });
    return;
  }
  try {
    const viewer = await db.transaction(async (tx) => {
      const [record] = await tx.insert(screeningViewers).values({
        id: randomUUID(),
        name: profile.name,
        email: profile.email,
        watermarkId: randomBytes(8).toString("hex"),
        active: true,
      }).returning();
      await tx.insert(screeningMarks).values({ watermarkId: record!.watermarkId, viewerName: record!.name });
      return record!;
    });
    await audit(`Approved registered user ${viewer.name} (${viewer.email}) for screening access.`);
    invalidateClerkDirectoryCache();
    res.json(ApproveScreenroomRegistrationResponse.parse(normalized(viewer)));
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === "23505") {
      const [already] = await db.select().from(screeningViewers).where(eq(screeningViewers.email, profile.email));
      if (already) {
        invalidateClerkDirectoryCache();
        res.json(ApproveScreenroomRegistrationResponse.parse(normalized(already)));
        return;
      }
    }
    throw err;
  }
});
router.patch("/viewers/:id", async (req, res): Promise<void> => {
  const { id } = UpdateScreenroomViewerParams.parse(req.params);
  const input = UpdateScreenroomViewerBody.parse(req.body);
  const [viewer] = await db.update(screeningViewers).set(input).where(eq(screeningViewers.id, id)).returning();
  if (!viewer) { res.status(404).json({ error: "Viewer not found." }); return; }
  if (!input.active) await db.delete(screeningLeases).where(eq(screeningLeases.viewerId, id));
  await audit(`${viewer.name}'s access was ${input.active ? "restored" : "revoked"}. Existing provider licenses may remain valid.`);
  invalidateClerkDirectoryCache();
  res.json(UpdateScreenroomViewerResponse.parse(normalized(viewer)));
});
router.delete("/viewers/:id", async (req, res): Promise<void> => {
  const { id } = DeleteScreenroomViewerParams.parse(req.params);
  const running = await db.select().from(screeningJobs).where(inArray(screeningJobs.status, ["queued", "processing"]));
  if (running.some((job) => job.viewerIds.includes(id))) { res.status(409).json({ error: "Wait for this viewer's preparation job to finish before removing access." }); return; }
  const [viewer] = await db.delete(screeningViewers).where(eq(screeningViewers.id, id)).returning();
  if (!viewer) { res.status(404).json({ error: "Viewer not found." }); return; }
  await db.delete(screeningLeases).where(eq(screeningLeases.viewerId, id));
  await audit(`Removed ${viewer.name}'s access. The shared video and viewer ID mapping were retained.`);
  invalidateClerkDirectoryCache();
  res.status(204).end();
});
router.post("/provider", async (_req, res): Promise<void> => {
  res.json(CheckScreenroomProviderResponse.parse(await refreshProvider(true)));
});
router.put("/provider/secret", async (req, res): Promise<void> => {
  const input = UpdateScreenroomProviderSecretBody.parse(req.body);
  await getEvent();
  const trimmed = input.apiSecret?.trim() || "";
  if (trimmed) {
    const encrypted = encryptProviderSecret(trimmed);
    await db.update(screeningEvents).set({ providerSecretEncrypted: encrypted }).where(eq(screeningEvents.id, "event"));
    await audit("Updated custom VdoCipher API key from admin settings.");
  } else {
    await db.update(screeningEvents).set({ providerSecretEncrypted: null }).where(eq(screeningEvents.id, "event"));
    await audit("Cleared custom VdoCipher API key; reverted to workspace environment secret.");
  }
  invalidateProviderSecretCache();
  const status = await refreshProvider(true, true);
  res.json(UpdateScreenroomProviderSecretResponse.parse(status));
});
router.post("/uploads", async (req, res): Promise<void> => {
  const input = RequestScreenroomUploadBody.parse(req.body);
  const identity = identityOf(req);
  const purpose = input.contentType.startsWith("image/") ? "screenshot" : "video";
  if (purpose === "screenshot" && input.size > 10485760) {
    res.status(413).json({ error: "Screenshots must be 10 MB or smaller." }); return;
  }
  // Bound unused tickets as well as media size.
  const pending = await db.select().from(screeningUploads).where(eq(screeningUploads.ownerId, identity.userId));
  const recent = pending.filter((upload) => Date.now() - upload.createdAt.getTime() < 86400000);
  for (const old of pending.filter((upload) => Date.now() - upload.createdAt.getTime() >= 86400000)) {
    await removeUpload(old.id, identity.userId).catch(() => req.log.warn("Expired private upload cleanup needs retry."));
  }
  if (recent.length >= 6) { res.status(429).json({ error: "Six private upload slots are already reserved. Finish processing or allow unused slots to expire after 24 hours." }); return; }
  const uploadURL = await storage.getObjectEntityUploadURL();
  const objectPath = storage.normalizeObjectEntityPath(uploadURL);
  const id = randomUUID();
  await db.insert(screeningUploads).values({ id, objectPath, ownerId: identity.userId, size: input.size, status: "reserved", purpose });
  // Object bytes stay private: no download/serving route is exposed.
  res.json(RequestScreenroomUploadResponse.parse({ id, uploadURL }));
});
router.post("/prepare", async (req, res): Promise<void> => {
  res.status(410).json({ error: "Personalized copy preparation has been replaced by one shared video. Refresh the site." });
});
export default router;
