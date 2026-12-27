import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { boolean, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const whatsappCmdCommands = pgTable("whatsapp_cmd_commands", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  trigger: text("trigger").notNull().default(""),
  command: text("command").notNull(),
  description: text("description").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  allowAiTrigger: boolean("allow_ai_trigger").notNull().default(true),
  lastOutput: text("last_output"),
  lastExitCode: integer("last_exit_code"),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertWhatsappCmdCommandSchema = createInsertSchema(
  whatsappCmdCommands,
).omit({
  id: true,
  lastOutput: true,
  lastExitCode: true,
  lastRunAt: true,
  createdAt: true,
  updatedAt: true,
});

export type WhatsappCmdCommand = typeof whatsappCmdCommands.$inferSelect;
export type InsertWhatsappCmdCommand = z.infer<
  typeof insertWhatsappCmdCommandSchema
>;
