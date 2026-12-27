import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const whatsappAgentSettings = pgTable("whatsapp_agent_settings", {
  id: integer("id").primaryKey().default(1),
  customerSelectionMessage: text("customer_selection_message").notNull(),
  customInstructions: text("custom_instructions").notNull().default(""),
  openaiApiKey: text("openai_api_key").notNull().default(""),
  aiModel: text("ai_model").notNull().default("gemini-3-flash-preview"),
  aiBaseUrl: text("ai_base_url").notNull().default(""),
  assistantMode: text("assistant_mode").notNull().default("assistant"),
  jarvisEnabled: boolean("jarvis_enabled").notNull().default(true),
  jarvisRequireConfirmation: boolean("jarvis_require_confirmation").notNull().default(true),
  jarvisAllowedNumbers: text("jarvis_allowed_numbers").notNull().default(""),
  websiteUrl: text("website_url").notNull().default(""),
  websiteKnowledge: text("website_knowledge").notNull().default(""),
  websiteSyncedAt: timestamp("website_synced_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertWhatsappAgentSettingsSchema = createInsertSchema(
  whatsappAgentSettings,
).omit({
  id: true,
  updatedAt: true,
});

export type WhatsappAgentSettings =
  typeof whatsappAgentSettings.$inferSelect;
export type InsertWhatsappAgentSettings = z.infer<
  typeof insertWhatsappAgentSettingsSchema
>;
