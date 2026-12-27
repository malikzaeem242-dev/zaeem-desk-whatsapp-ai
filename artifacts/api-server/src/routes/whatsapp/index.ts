import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  whatsappConversations,
  whatsappMessages,
  whatsappPaymentReceipts,
  whatsappAgentSettings,
  whatsappCmdCommands,
  whatsappHumanCommands,
} from "@workspace/db/schema";
import { and, eq, desc, sql, gte } from "drizzle-orm";
import {
  ConfirmHumanCommandBody,
  CreateHumanCommandBody,
  CreateWhatsappCmdCommandBody,
  ExecuteHumanCommandBody,
  GetWhatsappSettingsResponse,
  ListWhatsappPaymentReceiptsQueryParams,
  ListWhatsappPaymentReceiptsResponse,
  ReviewWhatsappPaymentReceiptBody,
  ReviewWhatsappPaymentReceiptParams,
  ReviewWhatsappPaymentReceiptResponse,
  SaveWhatsappSettingsBody,
  SaveWhatsappSettingsResponse,
  TestAiApiKeyBody,
  UpdateHumanCommandBody,
  UpdateWhatsappCmdCommandBody,
} from "@workspace/api-zod";
import {
  createOpenAIClient,
  GEMINI_OPENAI_BASE_URL,
  normalizeGeminiModel,
  resolveOpenAIConfig,
} from "@workspace/integrations-openai-ai-server";
import {
  getWhatsappAgentSettings,
  getQRCode,
  getConnectionStatus,
  getAiMode,
  setAiMode,
  disconnectWhatsApp,
  markWebsiteContextReset,
} from "../../services/whatsapp-bot";
import {
  executeSavedCmdCommand,
  listSavedCmdCommands,
} from "../../services/cmd-runner";
import {
  confirmPendingHumanAction,
  formatAiProviderError,
  incrementHumanCommandUsage,
  listCommandHistory,
  listSavedHumanCommands,
  redactSecrets,
  runHumanCommandAgent,
} from "../../services/human-agent";
import {
  extractFirstPublicUrl,
  scrapeWebsiteKnowledge,
} from "../../services/website-scraper";
import { requireOwner } from "../../middlewares/require-owner";

const router: IRouter = Router();

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

function serializeSettings(settings: Awaited<ReturnType<typeof getWhatsappAgentSettings>>) {
  const effective = resolveOpenAIConfig({
    apiKey: settings.openaiApiKey,
    baseURL: settings.aiBaseUrl,
  });
  const knowledge = settings.websiteKnowledge || "";
  return {
    customerSelectionMessage: settings.customerSelectionMessage,
    customInstructions: settings.customInstructions,
    hasApiKey: Boolean(effective.apiKey),
    apiKeyPreview: maskApiKey(effective.apiKey),
    aiModel: normalizeGeminiModel(settings.aiModel),
    aiBaseUrl: GEMINI_OPENAI_BASE_URL,
    assistantMode: settings.assistantMode,
    jarvisEnabled: settings.jarvisEnabled,
    jarvisRequireConfirmation: settings.jarvisRequireConfirmation,
    jarvisAllowedNumbers: settings.jarvisAllowedNumbers,
    websiteUrl: settings.websiteUrl || "",
    websiteKnowledgePreview: knowledge.slice(0, 1200),
    websiteKnowledgeChars: knowledge.length,
    websiteSyncedAt: settings.websiteSyncedAt
      ? settings.websiteSyncedAt.toISOString()
      : null,
    isConfigured: true,
  };
}

const cmdCreateSchema = CreateWhatsappCmdCommandBody;

const cmdUpdateSchema = UpdateWhatsappCmdCommandBody;

router.get("/whatsapp/payment-receipts", async (req, res): Promise<void> => {
  const parsedQuery = ListWhatsappPaymentReceiptsQueryParams.safeParse(req.query);
  if (!parsedQuery.success) {
    res.status(400).json({ error: parsedQuery.error.message });
    return;
  }

  const receipts = parsedQuery.data.status
    ? await db
        .select()
        .from(whatsappPaymentReceipts)
        .where(eq(whatsappPaymentReceipts.status, parsedQuery.data.status))
        .orderBy(desc(whatsappPaymentReceipts.createdAt))
    : await db
        .select()
        .from(whatsappPaymentReceipts)
        .orderBy(desc(whatsappPaymentReceipts.createdAt));

  res.json(ListWhatsappPaymentReceiptsResponse.parse(receipts));
});

router.patch(
  "/whatsapp/payment-receipts/:id",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsedParams = ReviewWhatsappPaymentReceiptParams.safeParse(
      req.params,
    );
    if (!parsedParams.success || !Number.isInteger(parsedParams.data.id)) {
      res.status(400).json({ error: "A valid receipt id is required." });
      return;
    }

    const parsedBody = ReviewWhatsappPaymentReceiptBody.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.message });
      return;
    }

    const [updated] = await db
      .update(whatsappPaymentReceipts)
      .set({
        status: parsedBody.data.status,
        reviewNote: parsedBody.data.reviewNote ?? null,
        reviewedAt: new Date(),
        reviewedBy: res.locals.ownerEmail,
      })
      .where(
        and(
          eq(whatsappPaymentReceipts.id, parsedParams.data.id),
          eq(whatsappPaymentReceipts.status, "pending"),
        ),
      )
      .returning();

    if (!updated) {
      const [existing] = await db
        .select({ id: whatsappPaymentReceipts.id })
        .from(whatsappPaymentReceipts)
        .where(eq(whatsappPaymentReceipts.id, parsedParams.data.id))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: "Receipt not found." });
        return;
      }

      res.status(409).json({ error: "This receipt has already been reviewed." });
      return;
    }

    res.json(ReviewWhatsappPaymentReceiptResponse.parse(updated));
  },
);

router.get("/whatsapp/qr", (_req, res) => {
  const qr = getQRCode();
  const connected = getConnectionStatus();
  res.json({ qr, connected });
});

router.post("/whatsapp/disconnect", async (_req, res) => {
  await disconnectWhatsApp();
  res.json({ success: true });
});

router.get("/whatsapp/conversations", async (_req, res) => {
  const convs = await db
    .select()
    .from(whatsappConversations)
    .orderBy(desc(whatsappConversations.lastMessageAt));
  res.json(convs);
});

router.get("/whatsapp/conversations/:id", async (req, res) => {
  const id = parseInt(req.params.id);
  const [conv] = await db
    .select()
    .from(whatsappConversations)
    .where(eq(whatsappConversations.id, id))
    .limit(1);

  if (!conv) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const msgs = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.conversationId, id))
    .orderBy(whatsappMessages.createdAt);

  res.json({ ...conv, messages: msgs });
});

router.get("/whatsapp/stats", async (_req, res) => {
  const [totalConvsResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(whatsappConversations);

  const [totalMsgsResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(whatsappMessages);

  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [msgs24hResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(whatsappMessages)
    .where(gte(whatsappMessages.createdAt, oneDayAgo));

  const [aiMsgs24hResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(whatsappMessages)
    .where(
      sql`${whatsappMessages.role} = 'assistant' AND ${whatsappMessages.createdAt} >= ${oneDayAgo}`,
    );

  res.json({
    totalConversations: Number(totalConvsResult.count),
    totalMessages: Number(totalMsgsResult.count),
    messagesLast24h: Number(msgs24hResult.count),
    aiResponsesLast24h: Number(aiMsgs24hResult.count),
    isConnected: getConnectionStatus(),
    aiMode: getAiMode(),
  });
});

router.get("/whatsapp/settings", async (_req, res): Promise<void> => {
  const settings = await getWhatsappAgentSettings();
  res.json(GetWhatsappSettingsResponse.parse(serializeSettings(settings)));
});

router.post(
  "/whatsapp/settings",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsedBody = SaveWhatsappSettingsBody.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.message });
      return;
    }

    const customerSelectionMessage =
      parsedBody.data.customerSelectionMessage.trim();
    if (!customerSelectionMessage) {
      res.status(400).json({
        error: "Customer selection message cannot be empty.",
      });
      return;
    }

    const current = await getWhatsappAgentSettings();
    const nextApiKey = parsedBody.data.clearApiKey
      ? ""
      : parsedBody.data.openaiApiKey?.trim()
        ? parsedBody.data.openaiApiKey.trim()
        : current.openaiApiKey;
    const nextAiModel = normalizeGeminiModel(
      parsedBody.data.aiModel?.trim() || current.aiModel,
    );
    const nextAiBaseUrl = GEMINI_OPENAI_BASE_URL;
    const nextAssistantMode =
      parsedBody.data.assistantMode ?? current.assistantMode;
    const nextJarvisEnabled =
      parsedBody.data.jarvisEnabled ?? current.jarvisEnabled;
    const nextJarvisRequireConfirmation =
      parsedBody.data.jarvisRequireConfirmation ??
      current.jarvisRequireConfirmation;
    const nextJarvisAllowedNumbers =
      parsedBody.data.jarvisAllowedNumbers !== undefined
        ? parsedBody.data.jarvisAllowedNumbers.trim()
        : current.jarvisAllowedNumbers;

    let nextWebsiteUrl = current.websiteUrl;
    let nextWebsiteKnowledge = current.websiteKnowledge;
    let nextWebsiteSyncedAt = current.websiteSyncedAt;

    if (parsedBody.data.clearWebsite) {
      nextWebsiteUrl = "";
      nextWebsiteKnowledge = "";
      nextWebsiteSyncedAt = null;
      markWebsiteContextReset();
    } else {
      const explicitUrl =
        typeof parsedBody.data.websiteUrl === "string"
          ? parsedBody.data.websiteUrl.trim()
          : undefined;
      const inlineUrl =
        extractFirstPublicUrl(customerSelectionMessage) ||
        extractFirstPublicUrl(parsedBody.data.customInstructions) ||
        "";
      const detectedUrl =
        explicitUrl === "" && current.websiteUrl
          ? ""
          : explicitUrl
            ? explicitUrl
            : inlineUrl || (explicitUrl === undefined ? current.websiteUrl : "");

      if (!detectedUrl && explicitUrl !== undefined) {
        if (current.websiteUrl || current.websiteKnowledge) {
          markWebsiteContextReset();
        }
        nextWebsiteUrl = "";
        nextWebsiteKnowledge = "";
        nextWebsiteSyncedAt = null;
      } else if (
        detectedUrl &&
        (detectedUrl !== current.websiteUrl || !current.websiteKnowledge)
      ) {
        markWebsiteContextReset();
        try {
          const synced = await scrapeWebsiteKnowledge(detectedUrl);
          nextWebsiteUrl = synced.normalizedUrl;
          nextWebsiteKnowledge = synced.knowledge;
          nextWebsiteSyncedAt = new Date(synced.syncedAt);
        } catch {
          nextWebsiteUrl = detectedUrl;
          nextWebsiteKnowledge = "";
          nextWebsiteSyncedAt = null;
        }
      }
    }

    const [saved] = await db
      .insert(whatsappAgentSettings)
      .values({
        id: 1,
        customerSelectionMessage,
        customInstructions: parsedBody.data.customInstructions.trim(),
        openaiApiKey: nextApiKey,
        aiModel: nextAiModel,
        aiBaseUrl: nextAiBaseUrl,
        assistantMode: nextAssistantMode,
        jarvisEnabled: nextJarvisEnabled,
        jarvisRequireConfirmation: nextJarvisRequireConfirmation,
        jarvisAllowedNumbers: nextJarvisAllowedNumbers,
        websiteUrl: nextWebsiteUrl,
        websiteKnowledge: nextWebsiteKnowledge,
        websiteSyncedAt: nextWebsiteSyncedAt,
      })
      .onConflictDoUpdate({
        target: whatsappAgentSettings.id,
        set: {
          customerSelectionMessage,
          customInstructions: parsedBody.data.customInstructions.trim(),
          openaiApiKey: nextApiKey,
          aiModel: nextAiModel,
          aiBaseUrl: nextAiBaseUrl,
          assistantMode: nextAssistantMode,
          jarvisEnabled: nextJarvisEnabled,
          jarvisRequireConfirmation: nextJarvisRequireConfirmation,
          jarvisAllowedNumbers: nextJarvisAllowedNumbers,
          websiteUrl: nextWebsiteUrl,
          websiteKnowledge: nextWebsiteKnowledge,
          websiteSyncedAt: nextWebsiteSyncedAt,
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json(
      SaveWhatsappSettingsResponse.parse(
        serializeSettings({
          customerSelectionMessage: saved.customerSelectionMessage,
          customInstructions: saved.customInstructions,
          openaiApiKey: saved.openaiApiKey,
          aiModel: saved.aiModel,
          aiBaseUrl: saved.aiBaseUrl,
          assistantMode: saved.assistantMode === "sales" ? "sales" : "assistant",
          jarvisEnabled: saved.jarvisEnabled,
          jarvisRequireConfirmation: saved.jarvisRequireConfirmation,
          jarvisAllowedNumbers: saved.jarvisAllowedNumbers,
          websiteUrl: saved.websiteUrl,
          websiteKnowledge: saved.websiteKnowledge,
          websiteSyncedAt: saved.websiteSyncedAt,
        }),
      ),
    );
  },
);

router.post(
  "/whatsapp/settings/sync-website",
  requireOwner,
  async (req, res): Promise<void> => {
    const rawUrl = typeof req.body?.websiteUrl === "string" ? req.body.websiteUrl.trim() : "";
    const current = await getWhatsappAgentSettings();
    const targetUrl =
      rawUrl ||
      current.websiteUrl ||
      extractFirstPublicUrl(current.customerSelectionMessage) ||
      extractFirstPublicUrl(current.customInstructions) ||
      "";

    if (!targetUrl) {
      res.status(400).json({
        ok: false,
        error: "Please enter a website or online store URL first.",
      });
      return;
    }

    try {
      const synced = await scrapeWebsiteKnowledge(targetUrl);
      const syncedDate = new Date(synced.syncedAt);
      const [saved] = await db
        .insert(whatsappAgentSettings)
        .values({
          id: 1,
          customerSelectionMessage: current.customerSelectionMessage,
          customInstructions: current.customInstructions,
          openaiApiKey: current.openaiApiKey,
          aiModel: current.aiModel,
          aiBaseUrl: current.aiBaseUrl,
          assistantMode: current.assistantMode,
          jarvisEnabled: current.jarvisEnabled,
          jarvisRequireConfirmation: current.jarvisRequireConfirmation,
          jarvisAllowedNumbers: current.jarvisAllowedNumbers,
          websiteUrl: synced.normalizedUrl,
          websiteKnowledge: synced.knowledge,
          websiteSyncedAt: syncedDate,
        })
        .onConflictDoUpdate({
          target: whatsappAgentSettings.id,
          set: {
            websiteUrl: synced.normalizedUrl,
            websiteKnowledge: synced.knowledge,
            websiteSyncedAt: syncedDate,
            updatedAt: new Date(),
          },
        })
        .returning();

      res.json({
        ok: true,
        title: synced.title,
        pagesScanned: synced.pagesScanned,
        productsFound: synced.productsFound,
        settings: serializeSettings({
          customerSelectionMessage: saved.customerSelectionMessage,
          customInstructions: saved.customInstructions,
          openaiApiKey: saved.openaiApiKey,
          aiModel: saved.aiModel,
          aiBaseUrl: saved.aiBaseUrl,
          assistantMode: saved.assistantMode === "sales" ? "sales" : "assistant",
          jarvisEnabled: saved.jarvisEnabled,
          jarvisRequireConfirmation: saved.jarvisRequireConfirmation,
          jarvisAllowedNumbers: saved.jarvisAllowedNumbers,
          websiteUrl: saved.websiteUrl,
          websiteKnowledge: saved.websiteKnowledge,
          websiteSyncedAt: saved.websiteSyncedAt,
        }),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to fetch website.";
      res.status(400).json({ ok: false, error: message });
    }
  },
);

router.post(
  "/whatsapp/settings/test-key",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsed = TestAiApiKeyBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.message });
      return;
    }

    const current = await getWhatsappAgentSettings();
    const apiKey = parsed.data.openaiApiKey?.trim() || current.openaiApiKey;
    const baseURL = GEMINI_OPENAI_BASE_URL;
    const model = normalizeGeminiModel(parsed.data.aiModel || current.aiModel);

    try {
      const client = createOpenAIClient({ apiKey, baseURL });
      const completion = await client.chat.completions.create({
        model,
        max_tokens: 32,
        messages: [{ role: "user", content: "Reply with OK." }],
      });
      const reply = completion.choices[0]?.message?.content?.trim() || "OK";
      res.json({ ok: true, model, reply });
    } catch (err: any) {
      const formatted = formatAiProviderError(err);
      res.status(400).json({
        ok: false,
        error: redactSecrets(formatted.message, [apiKey]),
      });
    }
  },
);

router.get("/whatsapp/commands", async (_req, res): Promise<void> => {
  const commands = await listSavedCmdCommands();
  res.json(commands);
});

router.post(
  "/whatsapp/commands",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsed = cmdCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [created] = await db
      .insert(whatsappCmdCommands)
      .values(parsed.data)
      .returning();

    res.status(201).json(created);
  },
);

router.patch(
  "/whatsapp/commands/:id",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid command id." });
      return;
    }
    const parsed = cmdUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [updated] = await db
      .update(whatsappCmdCommands)
      .set(parsed.data)
      .where(eq(whatsappCmdCommands.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Command not found." });
      return;
    }
    res.json(updated);
  },
);

router.delete(
  "/whatsapp/commands/:id",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid command id." });
      return;
    }

    const [deleted] = await db
      .delete(whatsappCmdCommands)
      .where(eq(whatsappCmdCommands.id, id))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Command not found." });
      return;
    }
    res.json({ deleted: true, id });
  },
);

router.post(
  "/whatsapp/commands/:id/run",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid command id." });
      return;
    }

    const [cmd] = await db
      .select()
      .from(whatsappCmdCommands)
      .where(eq(whatsappCmdCommands.id, id))
      .limit(1);

    if (!cmd) {
      res.status(404).json({ error: "Command not found." });
      return;
    }

    const result = await executeSavedCmdCommand(cmd);
    res.json(result);
  },
);

router.post("/whatsapp/ai-mode", (req, res) => {
  const { enabled } = req.body;
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  setAiMode(enabled);
  res.json({ success: true, aiMode: enabled });
});

router.get("/human-commands", async (_req, res): Promise<void> => {
  const items = await listSavedHumanCommands();
  res.json(items);
});

router.post(
  "/human-commands",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsed = CreateHumanCommandBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = await getWhatsappAgentSettings();
    const safeInstruction = redactSecrets(parsed.data.instruction, [
      settings.openaiApiKey,
    ]);
    const [created] = await db
      .insert(whatsappHumanCommands)
      .values({ ...parsed.data, instruction: safeInstruction })
      .returning();
    res.status(201).json(created);
  },
);

router.patch(
  "/human-commands/:id",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid human command id." });
      return;
    }
    const parsed = UpdateHumanCommandBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [updated] = await db
      .update(whatsappHumanCommands)
      .set(parsed.data)
      .where(eq(whatsappHumanCommands.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Human command not found." });
      return;
    }
    res.json(updated);
  },
);

router.delete(
  "/human-commands/:id",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid human command id." });
      return;
    }
    const [deleted] = await db
      .delete(whatsappHumanCommands)
      .where(eq(whatsappHumanCommands.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Human command not found." });
      return;
    }
    res.json({ deleted: true, id });
  },
);

router.post(
  "/human-commands/:id/run",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid human command id." });
      return;
    }
    const [cmd] = await db
      .select()
      .from(whatsappHumanCommands)
      .where(eq(whatsappHumanCommands.id, id))
      .limit(1);
    if (!cmd) {
      res.status(404).json({ error: "Human command not found." });
      return;
    }
    await incrementHumanCommandUsage(id);
    const settings = await getWhatsappAgentSettings();
    const result = await runHumanCommandAgent({
      instruction: cmd.instruction,
      source: "app",
      senderRef: res.locals.ownerEmail || "owner",
      apiKey: settings.openaiApiKey,
      baseURL: settings.aiBaseUrl,
      model: settings.aiModel,
      customInstructions: settings.customInstructions,
      allowPcControl: true,
      requireConfirmation: settings.jarvisRequireConfirmation,
    });
    res.json(result);
  },
);

router.post(
  "/human-commands/execute",
  requireOwner,
  async (req, res): Promise<void> => {
    const parsed = ExecuteHumanCommandBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = await getWhatsappAgentSettings();
    const result = await runHumanCommandAgent({
      instruction: parsed.data.instruction,
      source: "app",
      senderRef: res.locals.ownerEmail || "owner",
      existingHistoryId: parsed.data.historyId,
      saveTitle: parsed.data.saveTitle,
      apiKey: settings.openaiApiKey,
      baseURL: settings.aiBaseUrl,
      model: settings.aiModel,
      customInstructions: settings.customInstructions,
      allowPcControl: true,
      requireConfirmation: settings.jarvisRequireConfirmation,
    });
    res.json(result);
  },
);

router.post(
  "/human-commands/history/:id/confirm",
  requireOwner,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid history id." });
      return;
    }
    const parsed = ConfirmHumanCommandBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const settings = await getWhatsappAgentSettings();
    const result = await confirmPendingHumanAction({
      historyId: id,
      decision: parsed.data.decision,
      apiKey: settings.openaiApiKey,
    });
    res.json(result);
  },
);

router.get("/human-commands/history", async (_req, res): Promise<void> => {
  const rows = await listCommandHistory(60);
  res.json(
    rows.map((row) => ({
      ...row,
      actions: (() => {
        try {
          return JSON.parse(row.actionsJson || "[]");
        } catch {
          return [];
        }
      })(),
      pendingAction: (() => {
        try {
          return row.pendingActionJson ? JSON.parse(row.pendingActionJson) : null;
        } catch {
          return null;
        }
      })(),
    })),
  );
});

export default router;
