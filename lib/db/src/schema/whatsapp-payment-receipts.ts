import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import {
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { whatsappConversations } from "./whatsapp";

export const whatsappPaymentReceiptStatus = pgEnum(
  "whatsapp_payment_receipt_status",
  ["pending", "confirmed", "rejected"],
);

export const whatsappPaymentReceipts = pgTable("whatsapp_payment_receipts", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => whatsappConversations.id, { onDelete: "cascade" }),
  sourceMessageId: text("source_message_id").notNull().unique(),
  phoneNumber: text("phone_number").notNull(),
  contactName: text("contact_name"),
  amountPkr: text("amount_pkr"),
  transactionReference: text("transaction_reference"),
  transactionDate: text("transaction_date"),
  recipientName: text("recipient_name"),
  visibleTransferStatus: text("visible_transfer_status"),
  receiptSummary: text("receipt_summary").notNull(),
  status: whatsappPaymentReceiptStatus("status").notNull().default("pending"),
  reviewNote: text("review_note"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: text("reviewed_by"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const insertWhatsappPaymentReceiptSchema = createInsertSchema(
  whatsappPaymentReceipts,
).omit({
  id: true,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  reviewedBy: true,
  createdAt: true,
});

export type WhatsappPaymentReceipt =
  typeof whatsappPaymentReceipts.$inferSelect;
export type InsertWhatsappPaymentReceipt = z.infer<
  typeof insertWhatsappPaymentReceiptSchema
>;