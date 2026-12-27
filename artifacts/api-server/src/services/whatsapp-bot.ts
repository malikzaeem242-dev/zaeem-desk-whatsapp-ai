import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  Browsers,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
  normalizeMessageContent,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode";
import path from "path";
import fs from "fs";
import { db } from "@workspace/db";
import {
  whatsappConversations,
  whatsappMessages,
  whatsappPaymentReceipts,
  whatsappAgentSettings,
} from "@workspace/db/schema";
import { eq, sql } from "drizzle-orm";
import {
  createOpenAIClient,
  DEFAULT_GEMINI_MODEL,
  GEMINI_OPENAI_BASE_URL,
  normalizeGeminiModel,
  resolveOpenAIConfig,
} from "@workspace/integrations-openai-ai-server";
import {
  ensureCompatibleFormat,
  speechToText,
} from "@workspace/integrations-openai-ai-server/audio";
import { logger } from "../lib/logger";
import {
  executeSavedCmdCommand,
  listAiCallableCmdCommands,
} from "./cmd-runner";
import {
  confirmPendingHumanAction,
  redactSecrets,
  registerWhatsappMessengerBridge,
  runHumanCommandAgent,
} from "./human-agent";

const AUTH_DIR = path.resolve("./whatsapp-auth");

export const DEFAULT_CUSTOMER_SELECTION_MESSAGE = `Assalam-o-alaikum! Welcome to [Your Business Name].

How can I help you today? You can ask about:
1. Our products / services & prices
2. Current deals or bundles
3. Order placement & delivery details

(Replace this template with your own store name, catalog, prices, rules, and payment instructions — the AI will follow them for every customer.)`;

export const DEFAULT_CUSTOM_INSTRUCTIONS =
  "Be helpful, accurate, and natural. Understand the user's language (English, Urdu, or Roman Urdu) and follow all configured business instructions.";

const DEFAULT_CHATGPT_SYSTEM_PROMPT = `You are Zaeem Desk AI, a smart, helpful, and capable conversational AI assistant connected to WhatsApp.
- Understand context across the conversation and respond naturally, clearly, and intelligently in the same language the user writes (English, Urdu, Roman Urdu, etc.).
- You can answer general questions, explain concepts, draft messages, help with customer/business inquiries, and analyze images or voice notes.
- Follow the owner's custom instructions below.`;

const DEFAULT_SALES_SYSTEM_PROMPT = `You are the dedicated WhatsApp AI Sales & Customer Support Agent for the business defined in the instructions below.
- Strictly adopt the exact business identity, store/brand name, tone, product catalog, prices, offers, delivery policies, payment instructions, and sales workflow provided in BUSINESS SALES INSTRUCTIONS and OWNER CUSTOM INSTRUCTIONS.
- Handle any type of business (clothing brand, dollar shop, retail store, ecommerce, digital products, services, etc.) strictly according to what the owner configured.
- Reply in the same language the customer uses (English, Urdu, or Roman Urdu).
- Never invent products, prices, discounts, stock availability, delivery timelines, or payment accounts that are not specified in the instructions. If a detail is missing, politely state that the business owner/team will confirm it.
- Understand voice notes and images cleanly. If a customer sends a payment receipt screenshot, inspect what is visibly legible and state clearly that the owner/team will verify the transfer manually before final confirmation.`;

let qrCodeDataUrl: string | null = null;
let isConnected = false;
let sock: ReturnType<typeof makeWASocket> | null = null;
let botStarted = false;
let aiModeEnabled = true;

export type LoadedWhatsappSettings = {
  customerSelectionMessage: string;
  customInstructions: string;
  openaiApiKey: string;
  aiModel: string;
  aiBaseUrl: string;
  assistantMode: "assistant" | "sales";
  jarvisEnabled: boolean;
  jarvisRequireConfirmation: boolean;
  jarvisAllowedNumbers: string;
  websiteUrl: string;
  websiteKnowledge: string;
  websiteSyncedAt: Date | null;
};

export async function getWhatsappAgentSettings(): Promise<LoadedWhatsappSettings> {
  const [saved] = await db
    .select({
      customerSelectionMessage:
        whatsappAgentSettings.customerSelectionMessage,
      customInstructions: whatsappAgentSettings.customInstructions,
      openaiApiKey: whatsappAgentSettings.openaiApiKey,
      aiModel: whatsappAgentSettings.aiModel,
      aiBaseUrl: whatsappAgentSettings.aiBaseUrl,
      assistantMode: whatsappAgentSettings.assistantMode,
      jarvisEnabled: whatsappAgentSettings.jarvisEnabled,
      jarvisRequireConfirmation: whatsappAgentSettings.jarvisRequireConfirmation,
      jarvisAllowedNumbers: whatsappAgentSettings.jarvisAllowedNumbers,
      websiteUrl: whatsappAgentSettings.websiteUrl,
      websiteKnowledge: whatsappAgentSettings.websiteKnowledge,
      websiteSyncedAt: whatsappAgentSettings.websiteSyncedAt,
    })
    .from(whatsappAgentSettings)
    .where(eq(whatsappAgentSettings.id, 1))
    .limit(1);

  if (!saved) {
    return {
      customerSelectionMessage: DEFAULT_CUSTOMER_SELECTION_MESSAGE,
      customInstructions: DEFAULT_CUSTOM_INSTRUCTIONS,
      openaiApiKey: "",
      aiModel: DEFAULT_GEMINI_MODEL,
      aiBaseUrl: GEMINI_OPENAI_BASE_URL,
      assistantMode: "assistant",
      jarvisEnabled: true,
      jarvisRequireConfirmation: true,
      jarvisAllowedNumbers: "",
      websiteUrl: "",
      websiteKnowledge: "",
      websiteSyncedAt: null,
    };
  }

  return {
    customerSelectionMessage: saved.customerSelectionMessage,
    customInstructions: saved.customInstructions,
    openaiApiKey: saved.openaiApiKey || "",
    aiModel: normalizeGeminiModel(saved.aiModel),
    aiBaseUrl: GEMINI_OPENAI_BASE_URL,
    assistantMode: saved.assistantMode === "sales" ? "sales" : "assistant",
    jarvisEnabled: saved.jarvisEnabled ?? true,
    jarvisRequireConfirmation: saved.jarvisRequireConfirmation ?? true,
    jarvisAllowedNumbers: saved.jarvisAllowedNumbers || "",
    websiteUrl: saved.websiteUrl || "",
    websiteKnowledge: saved.websiteKnowledge || "",
    websiteSyncedAt: saved.websiteSyncedAt ?? null,
  };
}

type ExtractedPaymentReceipt = {
  replyLanguage: "english" | "urdu" | "roman_urdu";
  amountPkr: string | null;
  transactionReference: string | null;
  transactionDate: string | null;
  recipientName: string | null;
  visibleTransferStatus: string | null;
  receiptSummary: string;
};

type AIReply = {
  reply: string;
  receipt: ExtractedPaymentReceipt | null;
  skipSend?: boolean;
};

function boundedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().replace(/\s+/g, " ").slice(0, maxLength);
  return clean || null;
}

const pendingWhatsappConfirmations = new Map<string, number>();
const sentBotMessageIds = new Set<string>();
let websiteContextResetAt: Date | null = null;

export function markWebsiteContextReset(): void {
  websiteContextResetAt = new Date();
}
const recentBotReplies = new Map<string, number>();

function recordSentBotMessage(jid: string, text: string, msgId?: string | null) {
  if (msgId) {
    sentBotMessageIds.add(msgId);
    if (sentBotMessageIds.size > 400) {
      const first = sentBotMessageIds.values().next().value;
      if (first) sentBotMessageIds.delete(first);
    }
  }
  const key = `${jid.split(":")[0]}::${text.trim()}`;
  recentBotReplies.set(key, Date.now() + 25_000);
  for (const [k, exp] of recentBotReplies.entries()) {
    if (exp < Date.now()) recentBotReplies.delete(k);
  }
}

function isBotEcho(jid: string, text: string, msgId?: string | null): boolean {
  if (msgId && sentBotMessageIds.has(msgId)) return true;
  const key = `${jid.split(":")[0]}::${text.trim()}`;
  const exp = recentBotReplies.get(key);
  if (exp && exp >= Date.now()) {
    recentBotReplies.delete(key);
    return true;
  }
  return false;
}

function isOwnerSelfChat(remoteJid: string): boolean {
  const remoteBase = remoteJid.split(":")[0].replace(/@.+$/, "");
  if (!remoteBase) return false;
  const ownerId = (sock?.user?.id || "").split(":")[0].replace(/@.+$/, "");
  const ownerLid = ((sock?.user as any)?.lid || "").split(":")[0].replace(/@.+$/, "");
  return Boolean(
    (ownerId && remoteBase === ownerId) || (ownerLid && remoteBase === ownerLid),
  );
}

function isAllowedControllerNumber(
  phoneNumber: string,
  allowedList: string,
): boolean {
  const incomingDigits = phoneNumber.replace(/\D/g, "");
  if (incomingDigits.length < 7) return false;
  const entries = (allowedList || "")
    .split(/[,\n;]+/)
    .map((s) => s.replace(/\D/g, ""))
    .filter((d) => d.length >= 7);
  return entries.some(
    (allowed) =>
      allowed === incomingDigits ||
      allowed.slice(-10) === incomingDigits.slice(-10),
  );
}

export function getOwnerWhatsappJid(): string | null {
  const rawId = sock?.user?.id;
  if (!rawId) return null;
  const base = rawId.split(":")[0];
  return base.includes("@") ? base : `${base}@s.whatsapp.net`;
}

export async function sendWhatsappDirectMessage(
  target: string,
  text: string,
): Promise<string> {
  if (!sock || !isConnected) {
    throw new Error("WhatsApp is not connected.");
  }
  const normalized = target.includes("@")
    ? target
    : `${target.replace(/[^0-9]/g, "")}@s.whatsapp.net`;
  recordSentBotMessage(normalized, text);
  const sent = await sock.sendMessage(normalized, { text });
  recordSentBotMessage(normalized, text, sent?.key?.id);
  return normalized;
}

registerWhatsappMessengerBridge({
  isConnected: () => isConnected,
  getOwnerJid: getOwnerWhatsappJid,
  sendMessage: sendWhatsappDirectMessage,
});

export function getQRCode() {
  return qrCodeDataUrl;
}

export function getConnectionStatus() {
  return isConnected;
}

export function getAiMode() {
  return aiModeEnabled;
}

export function setAiMode(enabled: boolean) {
  aiModeEnabled = enabled;
}

export async function refreshQRCode() {
  if (sock) {
    try {
      await sock.ws.close();
    } catch {}
    sock = null;
  }
  isConnected = false;
  qrCodeDataUrl = null;
  botStarted = false;
  if (fs.existsSync(AUTH_DIR)) {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  }
  await startWhatsAppBot();
}

async function generateAIReply(
  history: { role: string; content: string }[],
  userMessage:
    | string
    | (
        | { type: "text"; text: string }
        | { type: "image_url"; image_url: { url: string } }
      )[],
  settings: LoadedWhatsappSettings,
  options: { analyzeImage?: boolean } = {},
): Promise<AIReply> {
  const { apiKey, baseURL } = resolveOpenAIConfig({
    apiKey: settings.openaiApiKey,
    baseURL: settings.aiBaseUrl,
  });

  const plainText =
    typeof userMessage === "string" ? userMessage.trim() : "";
  void plainText;

  if (!apiKey) {
    logger.warn("Skipping AI reply because no OpenAI API key is configured");
    return {
      reply: "",
      receipt: null,
      skipSend: true,
    };
  }

  try {
    const client = createOpenAIClient({ apiKey, baseURL });
    const model = normalizeGeminiModel(settings.aiModel);

    const imageInstructions = options.analyzeImage
      ? `\n\nThe latest user message includes an image. Inspect it and answer in the user's language. If it visibly appears to be a payment receipt, acknowledge receipt and say Zaeem will check Easypaisa manually before confirming. Never state that money arrived, that payment is verified, or that delivery is ready based only on the screenshot. Extract only fields that are visibly legible; use null for anything missing or unclear. Keep receiptSummary to one short sentence. Return one JSON object with exactly these keys: reply (string), replyLanguage (english|urdu|roman_urdu), isPaymentReceipt (boolean), amountPkr (string or null), transactionReference (string or null), transactionDate (string or null), recipientName (string or null), visibleTransferStatus (string or null), receiptSummary (string or null). Set isPaymentReceipt true only when the image appears to show a payment/transfer receipt.`
      : "";

    const websiteSection = settings.websiteKnowledge.trim()
      ? `\n\nATTACHED WEBSITE / ONLINE STORE KNOWLEDGE (Source: ${settings.websiteUrl || "Configured URL"}):\nYou represent this website / online store as its official WhatsApp AI agent. Answer customer questions about products, services, prices, options, availability, shipping/returns, and contact details using this live website data. Share exact prices and links when present. Never invent products, prices, or policies that are not listed here or in the owner's instructions.\n---\n${settings.websiteKnowledge.trim()}\n---`
      : `\n\nNOTE: No website or online store is attached. Work purely as a clean, general-purpose AI assistant (do not pretend to be any previously attached store or website from older chat turns).`;

    const basePrompt =
      settings.assistantMode === "sales"
        ? `${DEFAULT_SALES_SYSTEM_PROMPT}\n\nBUSINESS SALES INSTRUCTIONS & CATALOG\n---\n${settings.customerSelectionMessage}\n---`
        : DEFAULT_CHATGPT_SYSTEM_PROMPT;

    const systemPrompt = `${basePrompt}${websiteSection}\n\nOWNER CUSTOM INSTRUCTIONS\n${settings.customInstructions.trim() || "(No additional instructions.)"}`;

    const messages: any[] = [
      {
        role: "system",
        content: `${systemPrompt}${imageInstructions}`,
      },
      ...history.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
      { role: "user", content: userMessage },
    ];

    const completion = await client.chat.completions.create({
      model,
      max_tokens: options.analyzeImage ? 600 : 1200,
      messages,
      ...(options.analyzeImage
        ? { response_format: { type: "json_object" as const } }
        : {}),
    });

    const content = completion.choices[0]?.message?.content || "";
    if (!options.analyzeImage) {
      return {
        reply: content || "Sorry, I couldn't process that right now.",
        receipt: null,
      };
    }

    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const reply =
        boundedText(parsed.reply, 2000) ||
        "Sorry, I couldn't read that image clearly. Could you describe it?";
      const amountPkr = boundedText(parsed.amountPkr, 80);
      const transactionReference = boundedText(
        parsed.transactionReference,
        120,
      );
      const transactionDate = boundedText(parsed.transactionDate, 120);
      const recipientName = boundedText(parsed.recipientName, 160);
      const visibleTransferStatus = boundedText(
        parsed.visibleTransferStatus,
        120,
      );
      const messageText = Array.isArray(userMessage)
        ? userMessage.find((part) => part.type === "text")?.text || ""
        : userMessage;
      const paymentContext =
        /\b(easypaisa|payment|paid|receipt|transaction|transfer|sent money)\b|ادائیگی|ایزی ?پیسہ/iu.test(
          messageText,
        );
      const isPaymentReceipt =
        parsed.isPaymentReceipt === true ||
        paymentContext ||
        Boolean(
          amountPkr ||
            transactionReference ||
            transactionDate ||
            recipientName ||
            visibleTransferStatus,
        );
      const requestedLanguage = parsed.replyLanguage;
      const replyLanguage: ExtractedPaymentReceipt["replyLanguage"] =
        requestedLanguage === "urdu" || requestedLanguage === "roman_urdu"
          ? requestedLanguage
          : "english";

      return {
        reply,
        receipt: isPaymentReceipt
          ? {
              replyLanguage,
              amountPkr,
              transactionReference,
              transactionDate,
              recipientName,
              visibleTransferStatus,
              receiptSummary:
                boundedText(parsed.receiptSummary, 500) ||
                "A payment receipt screenshot was submitted. The transfer is not verified.",
            }
          : null,
      };
    } catch (err) {
      logger.warn({ err }, "Could not parse image analysis response");
      return {
        reply:
          "Sorry, I couldn't read that image clearly. Could you describe it?",
        receipt: null,
      };
    }
  } catch (err) {
    logger.error({ err }, "OpenAI response generation failed");
    return {
      reply:
        "Sorry, I'm having a bit of trouble right now. Please check the AI API key in Settings or try again in a moment.",
      receipt: null,
    };
  }
}

async function handleIncomingMessage(msg: any, sock: any) {
  try {
    if (!aiModeEnabled) return;

    const messageContent = normalizeMessageContent(msg.message) || msg.message;
    const imageMessage = messageContent?.imageMessage;
    const audioMessage = messageContent?.audioMessage;
    const text =
      messageContent?.conversation ||
      messageContent?.extendedTextMessage?.text ||
      imageMessage?.caption ||
      "";

    if (!text && !imageMessage && !audioMessage) return;

    const from = msg.key.remoteJid;
    if (!from || from.endsWith("@g.us") || from === "status@broadcast") return;

    if (isBotEcho(from, text, msg.key.id)) return;

    const selfChat = isOwnerSelfChat(from);
    if (msg.key.fromMe && !selfChat) return;

    const settings = await getWhatsappAgentSettings();
    const { apiKey, baseURL } = resolveOpenAIConfig({
      apiKey: settings.openaiApiKey,
      baseURL: settings.aiBaseUrl,
    });
    const phoneDigits = from.replace(/@.+$/, "");
    const allowPcControl = Boolean(
      settings.jarvisEnabled &&
        (selfChat || isAllowedControllerNumber(phoneDigits, settings.jarvisAllowedNumbers)),
    );

    const senderName =
      msg.pushName || from.replace("@s.whatsapp.net", "") || "Unknown";
    const phoneNumber = from.replace("@s.whatsapp.net", "");
    let persistedUserMessage = text;
    let aiUserMessage: Parameters<typeof generateAIReply>[1] = text;

    if (audioMessage && apiKey) {
      try {
        const client = createOpenAIClient({ apiKey, baseURL });
        const audioBuffer = await downloadMediaMessage(msg, "buffer", {}, {
          logger: sock.logger,
          reuploadRequest: sock.updateMediaMessage,
        });
        if (audioBuffer.length > 20 * 1024 * 1024) {
          throw new Error("Voice message exceeds the supported size limit");
        }

        const { buffer, format } = await ensureCompatibleFormat(audioBuffer);
        const transcript = (await speechToText(buffer, format, client)).trim();
        if (!transcript) {
          await sock.sendMessage(
            from,
            { text: "Sorry, I couldn't make out that voice note. Could you resend it or type your message?" },
            { quoted: msg },
          );
          return;
        }

        persistedUserMessage = `[Voice message transcript] ${transcript}`;
        aiUserMessage = `The user sent a voice message. Its transcription is: ${transcript}`;
      } catch (err) {
        logger.error({ err }, "Failed to process WhatsApp voice message");
        await sock.sendMessage(
          from,
          { text: "Sorry, I couldn't process that voice note. Please resend it or type your message." },
          { quoted: msg },
        );
        return;
      }
    } else if (imageMessage && apiKey) {
      try {
        const imageBuffer = await downloadMediaMessage(msg, "buffer", {}, {
          logger: sock.logger,
          reuploadRequest: sock.updateMediaMessage,
        });
        if (imageBuffer.length > 10 * 1024 * 1024) {
          throw new Error("Image exceeds the supported size limit");
        }

        const mimeType = imageMessage.mimetype?.startsWith("image/")
          ? imageMessage.mimetype
          : "image/jpeg";
        const imageDataUrl = `data:${mimeType};base64,${imageBuffer.toString("base64")}`;
        const imageText =
          text ||
          "The user sent this photo without a caption. Understand what is shown and respond helpfully.";

        persistedUserMessage = text ? `[Photo with caption] ${text}` : "[User sent a photo]";
        aiUserMessage = [
          { type: "text", text: imageText },
          { type: "image_url", image_url: { url: imageDataUrl } },
        ];
      } catch (err) {
        logger.error({ err }, "Failed to process WhatsApp photo");
        await sock.sendMessage(
          from,
          { text: "Sorry, I couldn't read that photo. Could you resend a clearer image or describe it in a message?" },
          { quoted: msg },
        );
        return;
      }
    }

    const existing = await db
      .select()
      .from(whatsappConversations)
      .where(eq(whatsappConversations.phoneNumber, phoneNumber))
      .limit(1);

    let conversationId: number;

    if (existing.length > 0) {
      conversationId = existing[0].id;
      await db
        .update(whatsappConversations)
        .set({
          lastMessage: persistedUserMessage || text || "[Media]",
          lastMessageAt: new Date(),
          messageCount: sql`${whatsappConversations.messageCount} + 1`,
        })
        .where(eq(whatsappConversations.id, conversationId));
    } else {
      const [newConv] = await db
        .insert(whatsappConversations)
        .values({
          phoneNumber,
          contactName: senderName,
          lastMessage: persistedUserMessage || text || "[Media]",
          messageCount: 1,
        })
        .returning();
      conversationId = newConv.id;
    }

    await db.insert(whatsappMessages).values({
      conversationId,
      role: "user",
      content: persistedUserMessage || text || "[Media]",
    });

    const history = await db
      .select()
      .from(whatsappMessages)
      .where(eq(whatsappMessages.conversationId, conversationId))
      .orderBy(whatsappMessages.createdAt)
      .limit(20);

    let aiReply = "";
    let receiptToSave: ExtractedPaymentReceipt | null = null;

    const filteredHistory = history
      .slice(0, -1)
      .filter((m) => !websiteContextResetAt || m.createdAt >= websiteContextResetAt);

    const aiResult = await generateAIReply(
      filteredHistory,
      aiUserMessage,
      settings,
      { analyzeImage: Boolean(imageMessage && apiKey) },
    );

    if (aiResult.skipSend || !aiResult.reply) {
      return;
    }
    aiReply = aiResult.reply;
    receiptToSave = aiResult.receipt;

    aiReply = redactSecrets(aiReply, [settings.openaiApiKey]);
    if (!aiReply) return;

    if (receiptToSave && imageMessage) {
      const receipt = receiptToSave;
      const userMessageId = history[history.length - 1]?.id;
      const details = [
        "[Payment receipt screenshot — unverified]",
        `Amount shown: ${receipt.amountPkr || "Not readable"}`,
        `Transaction reference: ${receipt.transactionReference || "Not readable"}`,
        `Date shown: ${receipt.transactionDate || "Not readable"}`,
        `Recipient shown: ${receipt.recipientName || "Not readable"}`,
        `Status shown in screenshot: ${receipt.visibleTransferStatus || "Not readable"}`,
        `AI summary: ${receipt.receiptSummary}`,
        text ? `Customer caption: ${text}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      if (userMessageId) {
        await db
          .update(whatsappMessages)
          .set({ content: details })
          .where(eq(whatsappMessages.id, userMessageId));
      }

      const messageSuffix =
        msg.key.id ??
        msg.messageTimestamp?.toString?.() ??
        Date.now().toString();
      await db
        .insert(whatsappPaymentReceipts)
        .values({
          conversationId,
          sourceMessageId: `${from}:${messageSuffix}`,
          phoneNumber,
          contactName: senderName,
          amountPkr: receipt.amountPkr,
          transactionReference: receipt.transactionReference,
          transactionDate: receipt.transactionDate,
          recipientName: receipt.recipientName,
          visibleTransferStatus: receipt.visibleTransferStatus,
          receiptSummary: receipt.receiptSummary,
        })
        .onConflictDoNothing({
          target: whatsappPaymentReceipts.sourceMessageId,
        });
    }

    await db.insert(whatsappMessages).values({
      conversationId,
      role: "assistant",
      content: aiReply,
    });

    await db
      .update(whatsappConversations)
      .set({
        lastMessage: aiReply,
        lastMessageAt: new Date(),
        messageCount: sql`${whatsappConversations.messageCount} + 1`,
      })
      .where(eq(whatsappConversations.id, conversationId));

    recordSentBotMessage(from, aiReply);
    const sentMsg = await sock.sendMessage(from, { text: aiReply }, { quoted: msg });
    recordSentBotMessage(from, aiReply, sentMsg?.key?.id);

    logger.info("WhatsApp AI reply sent");
  } catch (err) {
    logger.error({ err }, "Failed to handle WhatsApp message");
  }
}

export async function startWhatsAppBot() {
  if (botStarted) return;
  botStarted = true;

  if (!fs.existsSync(AUTH_DIR)) {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
  }

  async function connect() {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      browser: Browsers.ubuntu("Chrome"),
      printQRInTerminal: false,
      logger: {
        level: "silent",
        trace: () => {},
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: (msg: any) =>
          logger.error({ error: msg }, "WhatsApp connection error"),
        child: () => ({
          level: "silent",
          trace: () => {},
          debug: () => {},
          info: () => {},
          warn: () => {},
          error: () => {},
          child: () => ({} as any),
        }),
      },
    });

    sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          qrCodeDataUrl = await qrcode.toDataURL(qr);
          isConnected = false;
          logger.info("WhatsApp QR code generated");
        } catch (err) {
          logger.error({ err }, "WhatsApp QR generation failed");
        }
      }

      if (connection === "close") {
        isConnected = false;
        qrCodeDataUrl = null;
        const statusCode = (
          lastDisconnect?.error as
            | { output?: { statusCode?: number } }
            | undefined
        )?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        logger.info(
          { statusCode, shouldReconnect },
          "WhatsApp connection closed",
        );
        if (shouldReconnect) {
          setTimeout(connect, 3000);
        } else {
          botStarted = false;
          if (fs.existsSync(AUTH_DIR)) {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          }
          setTimeout(() => {
            startWhatsAppBot().catch((err) => {
              logger.error(
                { err },
                "Failed to restart WhatsApp bot after logout",
              );
            });
          }, 1000);
        }
      } else if (connection === "open") {
        isConnected = true;
        qrCodeDataUrl = null;
        logger.info("WhatsApp connected successfully");
      }
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify") return;
      for (const msg of messages) {
        if (msg.message) {
          await handleIncomingMessage(msg, sock);
        }
      }
    });
  }

  try {
    await connect();
  } catch (err) {
    botStarted = false;
    throw err;
  }
}

export async function disconnectWhatsApp() {
  if (sock) {
    try {
      await sock.logout();
    } catch {}
    sock = null;
  }
  isConnected = false;
  qrCodeDataUrl = null;
  botStarted = false;
  if (fs.existsSync(AUTH_DIR)) {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  }
  startWhatsAppBot().catch((err) => {
    logger.error(
      { err },
      "Failed to restart WhatsApp bot after disconnect",
    );
  });
}
