import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { db, whatsappAccessRequests } from "@workspace/db";
import {
  CreateAccessRequestBody,
  CreateAccessRequestResponse,
  GetMyAccessRequestResponse,
  ListAccessRequestsResponse,
  ReviewAccessRequestBody,
  ReviewAccessRequestParams,
  ReviewAccessRequestResponse,
} from "@workspace/api-zod";
import {
  requireOwner,
  requireSignedIn,
} from "../middlewares/require-owner";

const router: IRouter = Router();

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] || character);
}

function accessReviewUrl(requestId: number, decision: "accepted" | "rejected") {
  const configuredUrl = process.env.APP_PUBLIC_URL?.trim();
  if (!configuredUrl) throw new Error("APP_PUBLIC_URL is not configured");

  const normalizedUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(configuredUrl)
    ? configuredUrl
    : `https://${configuredUrl}`;
  const appUrl = new URL(normalizedUrl);
  const isLocalHttp =
    appUrl.protocol === "http:" &&
    (appUrl.hostname === "localhost" || appUrl.hostname === "127.0.0.1");
  if (
    appUrl.username ||
    appUrl.password ||
    (appUrl.protocol !== "https:" && !isLocalHttp)
  ) {
    throw new Error("APP_PUBLIC_URL must be a safe HTTPS URL");
  }

  const reviewUrl = new URL("/settings", appUrl);
  reviewUrl.searchParams.set("accessRequestId", String(requestId));
  reviewUrl.searchParams.set("decision", decision);
  return reviewUrl.toString();
}

async function emailOwnerAccessRequest(
  request: typeof whatsappAccessRequests.$inferSelect,
): Promise<void> {
  const ownerEmail = process.env.WHATSAPP_OWNER_EMAIL?.trim();
  if (!ownerEmail) throw new Error("WHATSAPP_OWNER_EMAIL is not configured");

  const acceptUrl = accessReviewUrl(request.id, "accepted");
  const rejectUrl = accessReviewUrl(request.id, "rejected");
  const safeEmail = escapeHtml(request.email);
  const safeNote = request.note ? escapeHtml(request.note) : "";
  const connectors = new ReplitConnectors();
  const response = await connectors.proxy("resend", "/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": `access-request-${request.id}-${request.createdAt.getTime()}`,
    },
    body: JSON.stringify({
      from: process.env.WHATSAPP_EMAIL_FROM?.trim() || "AI Agent Creator <onboarding@resend.dev>",
      to: ownerEmail,
      subject: "New dashboard access request",
      text: [
        `A user requested access to the WhatsApp dashboard: ${request.email}`,
        request.note ? `Note: ${request.note}` : null,
        "",
        "Review and confirm after signing in:",
        `Accept: ${acceptUrl}`,
        `Reject: ${rejectUrl}`,
        "",
        "Opening a link does not change access until you confirm in the owner console.",
      ].filter(Boolean).join("\n"),
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#20382c;line-height:1.6">
          <h1 style="font-size:22px">Dashboard access request</h1>
          <p><strong>${safeEmail}</strong> requested access to the WhatsApp dashboard.</p>
          ${safeNote ? `<p style="padding:14px;background:#f5f5ef;border-radius:8px;white-space:pre-wrap">${safeNote}</p>` : ""}
          <p>Choose an action, then sign in and confirm it in the owner console. Opening a link alone does not change access.</p>
          <p style="margin:24px 0">
            <a href="${escapeHtml(acceptUrl)}" style="display:inline-block;padding:12px 18px;margin-right:8px;border-radius:8px;background:#286b48;color:#fff;text-decoration:none;font-weight:bold">Review &amp; accept</a>
            <a href="${escapeHtml(rejectUrl)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#f6f4ef;color:#783d38;text-decoration:none;font-weight:bold;border:1px solid #dedbd2">Review &amp; reject</a>
          </p>
        </div>
      `,
    }),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as
      | { name?: unknown; message?: unknown }
      | null;
    const providerName = typeof payload?.name === "string" ? payload.name : "";
    const providerMessage = typeof payload?.message === "string" ? payload.message : "";
    const safeMessage = providerMessage
      .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]")
      .replace(/https?:\/\/\S+/g, "[provider URL]")
      .slice(0, 240);
    throw new Error(
      `Resend returned status ${response.status}${providerName ? ` (${providerName})` : ""}${safeMessage ? `: ${safeMessage}` : ""}`,
    );
  }
}

function toStatusResponse(
  row:
    | typeof whatsappAccessRequests.$inferSelect
    | undefined,
) {
  if (!row) {
    return {
      status: "not_requested" as const,
      note: null,
      createdAt: null,
      reviewedAt: null,
    };
  }

  return {
    status: row.status,
    note: row.note,
    createdAt: row.createdAt,
    reviewedAt: row.reviewedAt,
  };
}

router.get(
  "/auth/access-requests/me",
  requireSignedIn,
  async (req, res): Promise<void> => {
    const [row] = await db
      .select()
      .from(whatsappAccessRequests)
      .where(eq(whatsappAccessRequests.userId, res.locals.currentUserId))
      .limit(1);

    res.json(GetMyAccessRequestResponse.parse(toStatusResponse(row)));
  },
);

router.post(
  "/auth/access-requests",
  requireSignedIn,
  async (req, res): Promise<void> => {
    const parsedBody = CreateAccessRequestBody.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.message });
      return;
    }

    const userId = res.locals.currentUserId as string;
    const email = res.locals.currentUserEmail as string;
    const note = parsedBody.data.note?.trim() || null;
    const [existing] = await db
      .select()
      .from(whatsappAccessRequests)
      .where(eq(whatsappAccessRequests.userId, userId))
      .limit(1);

    if (existing?.status === "accepted") {
      res.status(201).json(
        CreateAccessRequestResponse.parse(toStatusResponse(existing)),
      );
      return;
    }

    let request = existing?.status === "pending" ? existing : undefined;

    if (existing?.status === "rejected") {
      const [updated] = await db
        .update(whatsappAccessRequests)
        .set({
          email,
          note,
          status: "pending",
          createdAt: new Date(),
          reviewedAt: null,
          reviewedBy: null,
        })
        .where(
          and(
            eq(whatsappAccessRequests.userId, userId),
            eq(whatsappAccessRequests.status, "rejected"),
          ),
        )
        .returning();

      request = updated;
    } else if (!existing) {
      const [created] = await db
        .insert(whatsappAccessRequests)
        .values({ userId, email, note })
        .onConflictDoNothing({ target: whatsappAccessRequests.userId })
        .returning();

      request = created;
    }

    if (!request) {
      const [current] = await db
        .select()
        .from(whatsappAccessRequests)
        .where(eq(whatsappAccessRequests.userId, userId))
        .limit(1);
      request = current;
    }

    if (!request) {
      res.status(409).json({ error: "The access request could not be created. Please try again." });
      return;
    }

    if (request.status === "pending") {
      try {
        await emailOwnerAccessRequest(request);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Unknown email delivery error";
        req.log.error(
          {
            requestId: request.id,
            reason: reason
              .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]")
              .slice(0, 300),
          },
          "Access request email notification failed",
        );
        res.status(503).json({
          error: "The request is saved, but the owner email could not be sent. Please retry to send the notification.",
        });
        return;
      }
    }

    res.status(201).json(CreateAccessRequestResponse.parse(toStatusResponse(request)));
  },
);

router.get(
  "/auth/access-requests",
  requireOwner,
  async (_req, res): Promise<void> => {
    const requests = await db
      .select()
      .from(whatsappAccessRequests)
      .where(eq(whatsappAccessRequests.status, "pending"))
      .orderBy(desc(whatsappAccessRequests.createdAt));

    res.json(ListAccessRequestsResponse.parse(requests));
  },
);

router.patch(
  "/auth/access-requests/:id",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsedParams = ReviewAccessRequestParams.safeParse(req.params);
    if (!parsedParams.success) {
      res.status(400).json({ error: parsedParams.error.message });
      return;
    }

    const parsedBody = ReviewAccessRequestBody.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.message });
      return;
    }

    const [updated] = await db
      .update(whatsappAccessRequests)
      .set({
        status: parsedBody.data.status,
        reviewedAt: new Date(),
        reviewedBy: res.locals.ownerEmail,
      })
      .where(
        and(
          eq(whatsappAccessRequests.id, parsedParams.data.id),
          eq(whatsappAccessRequests.status, "pending"),
        ),
      )
      .returning();

    if (!updated) {
      const [existing] = await db
        .select({ id: whatsappAccessRequests.id })
        .from(whatsappAccessRequests)
        .where(eq(whatsappAccessRequests.id, parsedParams.data.id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: "Access request not found." });
        return;
      }

      res.status(409).json({ error: "This request has already been reviewed." });
      return;
    }

    res.json(ReviewAccessRequestResponse.parse(updated));
  },
);

export default router;
