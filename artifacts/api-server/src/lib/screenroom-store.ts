import { db, pool, screeningActivity, screeningEvents, screeningJobs, screeningLeases, screeningViewers } from "@workspace/db";
import { desc, eq, gt } from "drizzle-orm";
import { randomUUID } from "node:crypto";

let schemaEnsured: Promise<void> | null = null;
function ensureEventSchema() {
  if (!schemaEnsured) {
    schemaEnsured = pool
      .query(
        `ALTER TABLE screening_events
          ADD COLUMN IF NOT EXISTS seat_limit integer NOT NULL DEFAULT 20,
          ADD COLUMN IF NOT EXISTS provider_secret_encrypted text`,
      )
      .then(() => undefined)
      .catch((err) => {
        schemaEnsured = null;
        throw err;
      });
  }
  return schemaEnsured;
}

export async function audit(message: string) {
  await db.insert(screeningActivity).values({ id: randomUUID(), message });
}
export async function getEvent() {
  await ensureEventSchema();
  let [event] = await db.select().from(screeningEvents).where(eq(screeningEvents.id, "event"));
  if (!event) {
    await db.insert(screeningEvents).values({
      id: "event", title: "Private screening", description: "An invitation-only viewing event.",
      status: "draft", visibleWatermark: true, seatLimit: 20,
    }).onConflictDoNothing();
    [event] = await db.select().from(screeningEvents).where(eq(screeningEvents.id, "event"));
  }
  if (!event) throw new Error("Event not initialized");
  return event;
}
export async function dashboardData() {
  await recoverInterruptedJobs();
  const [event, viewers, activeLeases, activity, jobs] = await Promise.all([
    getEvent(),
    db.select().from(screeningViewers).orderBy(desc(screeningViewers.createdAt)),
    db.select().from(screeningLeases).where(gt(screeningLeases.expiresAt, new Date())),
    db.select().from(screeningActivity).orderBy(desc(screeningActivity.createdAt)).limit(50),
    db.select().from(screeningJobs).orderBy(desc(screeningJobs.createdAt)).limit(10),
  ]);
  return { event, viewers, activeLeases, activity, jobs };
}
export async function recoverInterruptedJobs() {
  const recovered = await pool.query(
    "UPDATE screening_jobs SET status='failed',message='Preparation was interrupted. Existing provider copies were retained. Check provider status before retrying.' WHERE status IN ('queued','processing') AND heartbeat_at < now() - interval '2 minutes' RETURNING viewer_ids",
  );
  for (const row of recovered.rows) {
    await pool.query("UPDATE screening_viewers SET video_status='not_prepared' WHERE id=ANY($1::text[]) AND video_status='preparing'", [row.viewer_ids]);
  }
}
