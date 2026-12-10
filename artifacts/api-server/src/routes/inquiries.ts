import { Router, type IRouter } from "express";
import { desc } from "drizzle-orm";
import { clerkClient, getAuth } from "@clerk/express";
import rateLimit from "express-rate-limit";
import { db, inquiriesTable } from "@workspace/db";
import {
  CreateInquiryBody,
  CreateInquiryResponse,
  ListInquiriesResponse,
} from "@workspace/api-zod";
import { isVerifiedStudioAdmin } from "../lib/studio-auth";

const router: IRouter = Router();

const inquirySubmissionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: "Too many inquiries submitted. Please try again later.",
  },
});

router.post(
  "/inquiries",
  inquirySubmissionLimiter,
  async (req, res): Promise<void> => {
    const parsed = CreateInquiryBody.safeParse(req.body);
    if (!parsed.success) {
      req.log.warn({ errors: parsed.error.message }, "Invalid inquiry");
      res.status(400).json({ error: "Please check the inquiry details." });
      return;
    }

    const [inquiry] = await db
      .insert(inquiriesTable)
      .values({
        ...parsed.data,
        business: parsed.data.business || null,
      })
      .returning();

    res.status(201).json(CreateInquiryResponse.parse(inquiry));
  },
);

router.get("/inquiries", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");

  const auth = getAuth(req);
  if (!auth.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const user = await clerkClient.users.getUser(auth.userId);
  if (!isVerifiedStudioAdmin(user)) {
    req.log.warn({ userId: auth.userId }, "Non-admin inquiry access denied");
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const inquiries = await db
    .select()
    .from(inquiriesTable)
    .orderBy(desc(inquiriesTable.createdAt));

  res.json(ListInquiriesResponse.parse(inquiries));
});

export default router;