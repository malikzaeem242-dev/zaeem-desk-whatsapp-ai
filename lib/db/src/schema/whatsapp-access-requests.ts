import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import {
  index,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type WhatsappAccessRequestStatus =
  | "pending"
  | "accepted"
  | "rejected";

export const whatsappAccessRequests = pgTable(
  "whatsapp_access_requests",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    email: text("email").notNull(),
    note: text("note"),
    status: text("status")
      .$type<WhatsappAccessRequestStatus>()
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: text("reviewed_by"),
  },
  (table) => [
    uniqueIndex("whatsapp_access_requests_user_id_unique").on(table.userId),
    index("whatsapp_access_requests_status_idx").on(table.status),
  ],
);

export const insertWhatsappAccessRequestSchema = createInsertSchema(
  whatsappAccessRequests,
).omit({
  id: true,
  status: true,
  createdAt: true,
  reviewedAt: true,
  reviewedBy: true,
});

export type WhatsappAccessRequest =
  typeof whatsappAccessRequests.$inferSelect;
export type InsertWhatsappAccessRequest = z.infer<
  typeof insertWhatsappAccessRequestSchema
>;
