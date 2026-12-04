import test from "node:test";
import assert from "node:assert/strict";
import { db, screeningEvents, screeningJobs } from "@workspace/db";
import { PgDialect } from "drizzle-orm/pg-core";
import { prepareSharedVideo } from "./screenroom-media";

test("a missing private source records a useful failure without disabling an existing video", async (t) => {
  const updates: { table: unknown; values: Record<string, unknown>; condition: unknown }[] = [];
  // Exercise the real background-job catch/cleanup path without touching DB,
  // App Storage, the provider, or the user's selected video.
  t.mock.method(db, "update", (table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: async (condition: unknown) => { updates.push({ table, values, condition }); },
    }),
  }));
  t.mock.method(db, "select", () => ({
    from: () => ({ where: async () => [] }),
  }));
  t.mock.method(db, "insert", () => ({ values: async () => {} }));
  const deletion = t.mock.method(db, "delete", () => { throw new Error("Must not reset viewer sessions"); });
  await prepareSharedVideo("synthetic-job", "missing-source", "synthetic-organizer");
  assert.equal(deletion.mock.callCount(), 0);
  const failure = updates.find((update) => update.table === screeningJobs && update.values.status === "failed");
  assert.ok(failure);
  assert.match(String(failure.values.message), /private source could not be read/);
  assert.match(String(failure.values.message), /did not reserve a provider video/);
  const eventUpdate = updates.find((update) => update.table === screeningEvents);
  assert.ok(eventUpdate);
  const sql = new PgDialect().sqlToQuery(eventUpdate.condition as Parameters<PgDialect["sqlToQuery"]>[0]);
  assert.match(sql.sql, /"screening_events"\."video_id" is null/);
  assert.doesNotMatch(String(failure.values.message), /missing-source|synthetic-organizer/);
});
