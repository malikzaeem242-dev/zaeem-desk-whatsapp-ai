import { clerkClient, getAuth } from "@clerk/express";
import type { NextFunction, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { db, whatsappAccessRequests } from "@workspace/db";

type AuthenticatedIdentity = { userId: string; email: string };

async function getIdentity(req: Request): Promise<AuthenticatedIdentity | null> {
  const userId = getAuth(req).userId;
  if (!userId) return null;

  const user = await clerkClient.users.getUser(userId);
  const email =
    user.primaryEmailAddress?.emailAddress?.trim().toLowerCase() ?? "";

  if (!email) return null;
  return { userId, email };
}

export async function requireSignedIn(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const identity = await getIdentity(req);
    if (!identity) {
      res.status(getAuth(req).userId ? 403 : 401).json({
        error: "Sign in with an account that has an email address.",
      });
      return;
    }

    res.locals.currentUserId = identity.userId;
    res.locals.currentUserEmail = identity.email;
    next();
  } catch (err) {
    req.log.error({ err }, "Signed-in user lookup failed");
    res.status(503).json({ error: "Sign-in verification is temporarily unavailable." });
  }
}

export async function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const expectedEmail = process.env.WHATSAPP_OWNER_EMAIL?.trim().toLowerCase();
  if (!expectedEmail) {
    req.log.error("Owner email allowlist is not configured");
    res.status(503).json({ error: "Owner access is not configured." });
    return;
  }

  try {
    const identity = await getIdentity(req);
    if (!identity) {
      res.status(getAuth(req).userId ? 403 : 401).json({
        error: "Authentication required.",
      });
      return;
    }

    if (identity.email !== expectedEmail) {
      res.status(403).json({ error: "This account is not the dashboard owner." });
      return;
    }

    res.locals.currentUserId = identity.userId;
    res.locals.currentUserEmail = identity.email;
    res.locals.ownerEmail = identity.email;
    res.locals.isOwner = true;
    next();
  } catch (err) {
    req.log.error({ err }, "Owner authorization lookup failed");
    res.status(503).json({ error: "Owner authorization is temporarily unavailable." });
  }
}

export async function requireDashboardAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const identity = await getIdentity(req);
    if (!identity) {
      res.status(getAuth(req).userId ? 403 : 401).json({
        error: "Authentication required.",
      });
      return;
    }

    const ownerEmail = process.env.WHATSAPP_OWNER_EMAIL?.trim().toLowerCase();
    const isOwner = Boolean(ownerEmail && identity.email === ownerEmail);

    if (!isOwner) {
      const [approvedRequest] = await db
        .select({ id: whatsappAccessRequests.id })
        .from(whatsappAccessRequests)
        .where(
          and(
            eq(whatsappAccessRequests.userId, identity.userId),
            eq(whatsappAccessRequests.status, "accepted"),
          ),
        )
        .limit(1);

      if (!approvedRequest) {
        res.status(403).json({
          error: "Dashboard access has not been approved for this account.",
        });
        return;
      }
    }

    res.locals.currentUserId = identity.userId;
    res.locals.currentUserEmail = identity.email;
    res.locals.ownerEmail = identity.email;
    res.locals.isOwner = isOwner;
    next();
  } catch (err) {
    req.log.error({ err }, "Dashboard access lookup failed");
    res.status(503).json({ error: "Dashboard access is temporarily unavailable." });
  }
}