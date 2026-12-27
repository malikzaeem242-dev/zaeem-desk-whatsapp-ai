import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const whatsappHumanCommands = pgTable("whatsapp_human_commands", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  instruction: text("instruction").notNull(),
  category: text("category").notNull().default("general"),
  requiresConfirmation: boolean("requires_confirmation").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  useCount: integer("use_count").notNull().default(0),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const whatsappCommandHistory = pgTable("whatsapp_command_history", {
  id: serial("id").primaryKey(),
  source: text("source").notNull().default("app"),
  senderRef: text("sender_ref").notNull().default("owner"),
  instruction: text("instruction").notNull(),
  status: text("status").notNull().default("completed"),
  summary: text("summary").notNull().default(""),
  actionsJson: text("actions_json").notNull().default("[]"),
  pendingActionJson: text("pending_action_json"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertWhatsappHumanCommandSchema = createInsertSchema(
  whatsappHumanCommands,
).omit({
  id: true,
  useCount: true,
  lastUsedAt: true,
  createdAt: true,
  updatedAt: true,
});

export type WhatsappHumanCommand = typeof whatsappHumanCommands.$inferSelect;
export type InsertWhatsappHumanCommand = z.infer<
  typeof insertWhatsappHumanCommandSchema
>;
export type WhatsappCommandHistory = typeof whatsappCommandHistory.$inferSelect;
