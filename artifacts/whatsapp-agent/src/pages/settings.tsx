import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCurrentOwnerQueryKey,
  getGetWhatsappSettingsQueryKey,
  getListAccessRequestsQueryKey,
  useGetCurrentOwner,
  useGetWhatsappSettings,
  useListAccessRequests,
  useReviewAccessRequest,
  useSaveWhatsappSettings,
} from "@workspace/api-client-react";
import {
  Bot,
  Check,
  CircleAlert,
  ClipboardCopy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  LoaderCircle,
  LogOut,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserRoundCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { syncWebsiteKnowledge, testAiApiKey } from "@/lib/agent-api";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const defaultSelectionMessage = `Assalam-o-alaikum! Welcome to [Your Business Name].

How can I help you today? You can ask about:
1. Our products / services & prices
2. Current deals or bundles
3. Order placement & delivery details

(Replace this template with your own store name, catalog, prices, rules, and payment instructions — the AI will follow them for every customer.)`;

const GEMINI_MODELS = [
  "gemini-3-flash-preview",
  "gemini-flash-lite-latest",
  "gemini-3.1-flash-lite",
];

function useQRCode() {
  const [qr, setQr] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const poll = async () => {
    try {
      const response = await fetch(`${BASE}/api/whatsapp/qr`);
      if (response.ok) {
        const data = await response.json();
        setQr(data.qr || null);
        setConnected(Boolean(data.connected));
      }
    } catch {
      // Keep last known connection state if offline.
    }
  };
  useEffect(() => {
    void poll();
    const interval = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(interval);
  }, []);
  return { qr, connected, poll };
}

function prettyDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

type EmailReviewIntent = { id: number; decision: "accepted" | "rejected" };

function getEmailReviewIntent(): EmailReviewIntent | null {
  const params = new URLSearchParams(window.location.search);
  const id = Number(params.get("accessRequestId"));
  const decision = params.get("decision");
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    (decision !== "accepted" && decision !== "rejected")
  ) {
    return null;
  }
  return { id, decision };
}

export default function Settings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { qr, connected, poll } = useQRCode();
  const settingsQuery = useGetWhatsappSettings({
    query: { queryKey: getGetWhatsappSettingsQueryKey() },
  });
  const ownerQuery = useGetCurrentOwner({
    query: { queryKey: getGetCurrentOwnerQueryKey() },
  });
  const saveSettings = useSaveWhatsappSettings();

  const [customerSelectionMessage, setCustomerSelectionMessage] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiModel, setAiModel] = useState("gemini-3-flash-preview");
  const [assistantMode, setAssistantMode] = useState<"assistant" | "sales">(
    "assistant",
  );
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [syncingWebsite, setSyncingWebsite] = useState(false);
  const [showWebsitePreview, setShowWebsitePreview] = useState(false);
  const [websiteSyncNote, setWebsiteSyncNote] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const initialized = useRef(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [apiDirty, setApiDirty] = useState(false);

  useEffect(() => {
    if (settingsQuery.data && !initialized.current) {
      initialized.current = true;
      setCustomerSelectionMessage(
        settingsQuery.data.customerSelectionMessage || defaultSelectionMessage,
      );
      setCustomInstructions(settingsQuery.data.customInstructions || "");
      setAiModel(settingsQuery.data.aiModel || "gemini-3-flash-preview");
      setAssistantMode(
        settingsQuery.data.assistantMode === "sales" ? "sales" : "assistant",
      );
      setWebsiteUrl(settingsQuery.data.websiteUrl || "");
    }
  }, [settingsQuery.data]);

  const onSave = async (options?: { clearApiKey?: boolean; clearWebsite?: boolean }) => {
    const removingWebsite =
      Boolean(options?.clearWebsite) ||
      (!websiteUrl.trim() && Boolean(settingsQuery.data?.websiteUrl));
    try {
      const updated = await saveSettings.mutateAsync({
        data: {
          customerSelectionMessage:
            customerSelectionMessage.trim() || defaultSelectionMessage,
          customInstructions,
          ...(options?.clearApiKey
            ? { clearApiKey: true }
            : apiKeyInput.trim()
              ? { openaiApiKey: apiKeyInput.trim() }
              : {}),
          aiModel: aiModel.trim() || "gemini-3-flash-preview",
          assistantMode,
          ...(removingWebsite
            ? { clearWebsite: true, websiteUrl: "" }
            : { websiteUrl: websiteUrl.trim() }),
        },
      });
      queryClient.setQueryData(getGetWhatsappSettingsQueryKey(), updated);
      setDirty(false);
      setApiDirty(false);
      if (apiKeyInput.trim() || options?.clearApiKey) {
        setApiKeyInput("");
      }
      if (removingWebsite) {
        setWebsiteUrl("");
        setWebsiteSyncNote(null);
        setShowWebsitePreview(false);
      } else if (updated.websiteUrl) {
        setWebsiteUrl(updated.websiteUrl);
      }
      toast({
        title: options?.clearApiKey
          ? "API key cleared"
          : removingWebsite
            ? "Website removed"
            : "Settings saved",
        description: removingWebsite
          ? "Website agent stopped — AI now works as a normal AI assistant."
          : "Your AI configuration and instructions are live for future WhatsApp messages.",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Couldn’t save settings",
        description: "Your edits are still here. Please try again.",
      });
    }
  };

  const onSyncWebsite = async () => {
    const candidate = websiteUrl.trim();
    if (!candidate) {
      toast({
        variant: "destructive",
        title: "Website link required",
        description: "Paste your store or website URL first (e.g. https://yourstore.com).",
      });
      return;
    }
    setSyncingWebsite(true);
    setWebsiteSyncNote(null);
    try {
      const res = await syncWebsiteKnowledge(candidate);
      if (res.ok && res.settings) {
        queryClient.setQueryData(getGetWhatsappSettingsQueryKey(), res.settings);
        const savedUrl =
          typeof res.settings.websiteUrl === "string"
            ? res.settings.websiteUrl
            : candidate;
        setWebsiteUrl(savedUrl);
        setDirty(false);
        const chars =
          typeof res.settings.websiteKnowledgeChars === "number"
            ? res.settings.websiteKnowledgeChars
            : 0;
        const msg = `Synced ${res.pagesScanned || 1} page(s)${
          res.productsFound ? ` & ${res.productsFound} product(s)` : ""
        } (${chars.toLocaleString()} chars learned).`;
        setWebsiteSyncNote({ ok: true, message: msg });
        toast({
          title: "Website agent synced",
          description: msg,
        });
      } else {
        const errMsg = res.error || "Failed to sync website.";
        setWebsiteSyncNote({ ok: false, message: errMsg });
        toast({
          variant: "destructive",
          title: "Website sync failed",
          description: errMsg,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach that website.";
      setWebsiteSyncNote({ ok: false, message: msg });
      toast({
        variant: "destructive",
        title: "Website sync failed",
        description: msg,
      });
    } finally {
      setSyncingWebsite(false);
    }
  };

  const onTestKey = async () => {
    setTestingKey(true);
    setTestResult(null);
    try {
      const res = await testAiApiKey({
        openaiApiKey: apiKeyInput.trim() || undefined,
        aiModel: aiModel.trim() || "gemini-3-flash-preview",
      });
      if (res.ok) {
        setTestResult({
          ok: true,
          message: `Connected to ${res.model || aiModel} (${res.reply || "OK"})`,
        });
        toast({
          title: "API key verified",
          description: `Model ${res.model || aiModel} responded successfully.`,
        });
      } else {
        setTestResult({ ok: false, message: res.error || "Verification failed." });
      }
    } catch (err: any) {
      const msg = err?.message || "API key test failed.";
      setTestResult({ ok: false, message: msg });
      toast({ variant: "destructive", title: "API key test failed", description: msg });
    } finally {
      setTestingKey(false);
    }
  };

  const onDisconnect = async () => {
    if (
      !window.confirm(
        "Disconnect WhatsApp? You will need to scan a new QR code to reconnect.",
      )
    )
      return;
    setDisconnecting(true);
    try {
      const response = await fetch(`${BASE}/api/whatsapp/disconnect`, {
        method: "POST",
      });
      if (!response.ok) throw new Error("Disconnect request failed");
      toast({
        title: "WhatsApp disconnected",
        description:
          "A fresh QR code will be available when you are ready to reconnect.",
      });
      await poll();
    } catch {
      toast({
        variant: "destructive",
        title: "Couldn’t disconnect",
        description: "Please try again.",
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(customerSelectionMessage);
      toast({
        title: "Copied",
        description: "The customer selection message is ready to paste.",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description: "Select the message and copy it manually.",
      });
    }
  };

  const settingsError = settingsQuery.isError;
  const ownerOnly = ownerQuery.data?.isOwner === true;
  const hasApiKey = Boolean(settingsQuery.data?.hasApiKey);
  const apiKeyPreview = settingsQuery.data?.apiKeyPreview || "";

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-8 px-4 pb-12 pt-7 md:px-9 md:pt-10">
      <header className="border-b border-border pb-7">
        <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-primary">
          <Smartphone className="h-4 w-4" /> Workspace / Agent setup
        </div>
        <h1 className="font-display text-4xl font-extrabold tracking-[-.045em] md:text-[46px]">
          Settings
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          Configure your Gemini Studio API key, assistant mode, and WhatsApp
          instructions. Changes apply immediately to incoming chats.
        </p>
      </header>

      <section className="grid gap-5 lg:grid-cols-[.78fr_1.22fr]">
        <div className="rounded-2xl border border-border bg-card p-5 md:p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold">WhatsApp connection</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Account link status
              </p>
            </div>
          </div>
          <div
            className={`mt-5 flex items-start gap-3 rounded-xl border p-4 ${
              connected
                ? "border-primary/20 bg-primary/[.06]"
                : "border-border bg-muted/50"
            }`}
          >
            <span
              className={`mt-1 h-2.5 w-2.5 rounded-full ${
                connected ? "bg-primary" : "bg-muted-foreground/40"
              }`}
            />
            <div>
              <p className={`text-sm font-bold ${connected ? "text-primary" : ""}`}>
                {connected
                  ? "Connected and listening"
                  : qr
                    ? "Waiting for your scan"
                    : "Not connected"}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {connected
                  ? "Incoming WhatsApp messages are routed to your AI assistant."
                  : "Scan the WhatsApp link code below or on Dashboard."}
              </p>
            </div>
          </div>
          {ownerOnly && !connected && qr && (
            <div className="mt-4 flex justify-center rounded-xl bg-[#f1f0e8] p-4">
              <img
                src={qr}
                alt="WhatsApp linking QR code"
                className="h-44 w-44 rounded-lg border border-border bg-card p-1"
              />
            </div>
          )}
          {ownerOnly && connected && (
            <Button
              data-testid="button-disconnect-whatsapp"
              variant="outline"
              onClick={onDisconnect}
              disabled={disconnecting}
              className="mt-4 w-full text-destructive hover:text-destructive"
            >
              <LogOut className="mr-2 h-4 w-4" />
              {disconnecting ? "Disconnecting…" : "Disconnect WhatsApp"}
            </Button>
          )}
          {!ownerOnly && !connected && (
            <p className="mt-4 rounded-lg bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">
              WhatsApp connection controls are available to the workspace owner.
            </p>
          )}
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-[#d6dfd4] bg-[#eaf0e7] p-6 md:p-8">
          <div className="absolute -right-10 -top-12 h-52 w-52 rounded-full border-[28px] border-primary/[.055]" />
          <div className="relative">
            <div className="inline-flex items-center gap-2 rounded-full bg-card/75 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-primary">
              <Bot className="h-3.5 w-3.5" /> AI Assistant Capabilities
            </div>
            <h2 className="mt-5 max-w-lg font-display text-2xl font-extrabold leading-tight tracking-tight">
              Gemini AI intelligence connected directly to your WhatsApp.
            </h2>
            <p className="mt-3 max-w-lg text-sm leading-6 text-muted-foreground">
              Add your Gemini Studio API key below to power your WhatsApp AI
              assistant. Once connected, Zaeem Desk understands English and
              Roman Urdu, maintains conversation context, and handles replies
              automatically.
            </p>
            <div className="mt-6 flex flex-wrap gap-2 text-[11px] font-semibold text-foreground/75">
              <span className="rounded-lg border border-primary/10 bg-card/70 px-3 py-2">
                Full AI conversation
              </span>
              <span className="rounded-lg border border-primary/10 bg-card/70 px-3 py-2">
                English &amp; Roman Urdu
              </span>
              <span className="rounded-lg border border-primary/10 bg-card/70 px-3 py-2">
                Gemini Studio API
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Google AI Studio (Gemini) API Key & Model Settings */}
      <section className="rounded-2xl border border-border bg-card shadow-[0_8px_30px_-28px_rgba(29,58,42,.4)]">
        <div className="flex flex-col justify-between gap-3 border-b border-border/75 px-5 py-5 md:flex-row md:items-center md:px-7">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary">
              <KeyRound className="h-3.5 w-3.5" /> Google AI Studio
            </div>
            <h2 className="mt-2 font-display text-xl font-bold">
              Gemini Studio API Key & Assistant Mode
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Add, update, or remove your Google AI Studio Gemini API key (from
              aistudio.google.com). Only Gemini Studio is used to power the
              agent.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start md:self-center">
            <span
              data-testid="badge-api-key-status"
              className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                hasApiKey
                  ? "bg-primary/10 text-primary"
                  : "bg-[#f5edda] text-[#816529]"
              }`}
            >
              {hasApiKey
                ? `Configured (${apiKeyPreview || "saved"})`
                : "No Gemini Key Saved"}
            </span>
          </div>
        </div>

        <div className="space-y-6 p-5 md:p-7">
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="openai-api-key"
                className="mb-2 block text-xs font-bold"
              >
                {hasApiKey
                  ? "Replace / Update Gemini Studio API Key"
                  : "Gemini Studio API Key"}
              </label>
              <div className="relative flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="openai-api-key"
                    data-testid="input-openai-api-key"
                    type={showApiKey ? "text" : "password"}
                    value={apiKeyInput}
                    readOnly={!ownerOnly}
                    onChange={(e) => {
                      setApiKeyInput(e.target.value);
                      setApiDirty(true);
                    }}
                    placeholder={
                      hasApiKey
                        ? `Current: ${apiKeyPreview} — enter new AIza... key`
                        : "AIzaSy..."
                    }
                    className="pr-10 font-mono text-xs"
                  />
                  <button
                    type="button"
                    aria-label={showApiKey ? "Hide API key" : "Show API key"}
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showApiKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Leave blank when saving other fields to keep your existing Gemini
                key.
              </p>
            </div>

            <div>
              <label htmlFor="ai-model" className="mb-2 block text-xs font-bold">
                Gemini Model
              </label>
              <Input
                id="ai-model"
                data-testid="input-ai-model"
                value={aiModel}
                readOnly={!ownerOnly}
                onChange={(e) => {
                  setAiModel(e.target.value);
                  setApiDirty(true);
                }}
                placeholder="gemini-3-flash-preview"
                className="font-mono text-xs"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {GEMINI_MODELS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={!ownerOnly}
                    onClick={() => {
                      setAiModel(preset);
                      setApiDirty(true);
                    }}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      aiModel === preset
                        ? "border-primary bg-primary/10 font-semibold text-primary"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="mb-2 block text-xs font-bold">
              WhatsApp AI Behavior Mode
            </span>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                data-testid="button-mode-assistant"
                disabled={!ownerOnly}
                onClick={() => {
                  setAssistantMode("assistant");
                  setApiDirty(true);
                }}
                className={`rounded-xl border p-3 text-left transition-all ${
                  assistantMode === "assistant"
                    ? "border-primary bg-primary/[.07] ring-1 ring-primary/30"
                    : "border-border hover:bg-muted/40"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Sparkles className="h-3.5 w-3.5 text-primary" /> Full AI
                  Assistant
                </div>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  General intelligent conversational assistant (English & Roman Urdu)
                </p>
              </button>
              <button
                type="button"
                data-testid="button-mode-sales"
                disabled={!ownerOnly}
                onClick={() => {
                  setAssistantMode("sales");
                  setApiDirty(true);
                }}
                className={`rounded-xl border p-3 text-left transition-all ${
                  assistantMode === "sales"
                    ? "border-primary bg-primary/[.07] ring-1 ring-primary/30"
                    : "border-border hover:bg-muted/40"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Bot className="h-3.5 w-3.5 text-primary" /> Sales Agent
                </div>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  Custom business sales, catalog &amp; receipt capture
                </p>
              </button>
            </div>
          </div>

          {testResult && (
            <div
              data-testid="alert-api-key-test"
              className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                testResult.ok
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              }`}
            >
              {testResult.message}
            </div>
          )}

          {ownerOnly && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-5">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="button-test-api-key"
                  onClick={onTestKey}
                  disabled={testingKey || (!apiKeyInput.trim() && !hasApiKey)}
                >
                  {testingKey ? (
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="mr-2 h-4 w-4" />
                  )}
                  Test Gemini Key
                </Button>
                {hasApiKey && (
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="button-clear-api-key"
                    onClick={() => void onSave({ clearApiKey: true })}
                    disabled={saveSettings.isPending}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Remove Key
                  </Button>
                )}
              </div>
              <Button
                type="button"
                data-testid="button-save-api-settings"
                onClick={() => void onSave()}
                disabled={
                  saveSettings.isPending ||
                  (!apiDirty && !apiKeyInput.trim() && !dirty)
                }
                className="min-w-44"
              >
                {saveSettings.isPending ? (
                  <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Check className="mr-2 h-4 w-4" />
                )}
                {saveSettings.isPending ? "Saving…" : "Save Gemini Key & Mode"}
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Customer-facing copy & instructions */}
      <section className="rounded-2xl border border-border bg-card shadow-[0_8px_30px_-28px_rgba(29,58,42,.4)]">
        <div className="flex flex-col justify-between gap-3 border-b border-border/75 px-5 py-5 md:flex-row md:items-center md:px-7">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary">
              <MessageSquareText className="h-3.5 w-3.5" /> Prompt & copy
            </div>
            <h2 className="mt-2 font-display text-xl font-bold">
              Selection message & instructions
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Customize how the AI responds to WhatsApp users.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start md:self-center">
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                dirty
                  ? "bg-[#f5edda] text-[#816529]"
                  : "bg-primary/10 text-primary"
              }`}
            >
              {dirty ? "Unsaved edits" : "Saved"}
            </span>
          </div>
        </div>
        {settingsQuery.isLoading ? (
          <div className="space-y-4 p-5 md:p-7">
            <Skeleton className="h-4 w-52" />
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : settingsError ? (
          <div className="p-7 text-center">
            <CircleAlert className="mx-auto h-8 w-8 text-destructive" />
            <h3 className="mt-3 font-display text-lg font-bold">
              Settings are unavailable
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Your saved content has not been changed.
            </p>
            <Button
              variant="outline"
              onClick={() => void settingsQuery.refetch()}
              className="mt-4"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Try again
            </Button>
          </div>
        ) : (
          <div className="space-y-6 p-5 md:p-7">
            {!ownerOnly && (
              <div className="rounded-lg border border-border bg-muted/45 px-3.5 py-3 text-xs leading-5 text-muted-foreground">
                You can view the saved agent messages. Only the workspace owner
                can edit or save bot settings.
              </div>
            )}

            {/* Attached Website / Online Store Link */}
            <div className="space-y-3 rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-primary" />
                  <label htmlFor="website-url" className="text-xs font-bold">
                    Attach Website or Online Store Link{" "}
                    <span className="font-normal text-muted-foreground">
                      (optional — turns the AI into that website’s agent)
                    </span>
                  </label>
                </div>
                {(settingsQuery.data?.websiteKnowledgeChars || 0) > 0 && (
                  <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold text-primary">
                    Synced · {(settingsQuery.data?.websiteKnowledgeChars || 0).toLocaleString()} chars
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="website-url"
                  data-testid="input-website-url"
                  value={websiteUrl}
                  readOnly={!ownerOnly}
                  onChange={(e) => {
                    setWebsiteUrl(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="https://yourstore.com (Shopify, WooCommerce, or any website)"
                  className="flex-1 bg-card text-xs"
                />
                {ownerOnly && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      data-testid="button-sync-website"
                      onClick={() => void onSyncWebsite()}
                      disabled={syncingWebsite || !websiteUrl.trim()}
                      className="shrink-0"
                    >
                      {syncingWebsite ? (
                        <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="mr-2 h-4 w-4" />
                      )}
                      {syncingWebsite ? "Scanning…" : "Sync Website"}
                    </Button>
                    {(websiteUrl.trim() || settingsQuery.data?.websiteUrl) && (
                      <Button
                        type="button"
                        variant="outline"
                        data-testid="button-clear-website"
                        onClick={() => void onSave({ clearWebsite: true })}
                        disabled={saveSettings.isPending || syncingWebsite}
                        className="shrink-0 text-destructive hover:text-destructive"
                      >
                        <X className="mr-1.5 h-4 w-4" />
                        Remove
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <p className="text-[11px] leading-5 text-muted-foreground">
                Paste your online store or website link here and click{" "}
                <strong>Sync Website</strong> (or paste any{" "}
                <code className="rounded bg-muted px-1">https://</code> link in{" "}
                <strong>Business instructions &amp; catalog</strong> and save). The AI reads your live pages, product catalog, prices, and policies so customers can chat with it like that website’s official agent.
              </p>

              {websiteSyncNote && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    websiteSyncNote.ok
                      ? "border-primary/25 bg-primary/[.06] text-primary"
                      : "border-destructive/30 bg-destructive/10 text-destructive"
                  }`}
                >
                  {websiteSyncNote.message}
                </div>
              )}

              {settingsQuery.data?.websiteKnowledgePreview && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowWebsitePreview((v) => !v)}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    {showWebsitePreview
                      ? "Hide synced website knowledge"
                      : "Preview synced website knowledge"}
                  </button>
                  {showWebsitePreview && (
                    <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-3 font-mono text-[11px] leading-5 text-muted-foreground">
                      {settingsQuery.data.websiteKnowledgePreview}
                      {(settingsQuery.data.websiteKnowledgeChars || 0) > 1200 ? "\n…" : ""}
                    </pre>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="mb-2 flex items-end justify-between gap-3">
                <label
                  htmlFor="custom-instructions"
                  className="text-xs font-bold"
                >
                  Custom instructions for the AI
                </label>
                <span className="text-[10px] text-muted-foreground">
                  {customInstructions.length}/25000
                </span>
              </div>
              <Textarea
                id="custom-instructions"
                data-testid="input-custom-instructions"
                value={customInstructions}
                readOnly={!ownerOnly}
                onChange={(event) => {
                  setCustomInstructions(event.target.value.slice(0, 25000));
                  setDirty(true);
                }}
                maxLength={25000}
                placeholder="Example: Act like a helpful, concise WhatsApp AI assistant in English & Roman Urdu."
                className={`min-h-[145px] resize-y bg-background text-sm leading-6 ${
                  !ownerOnly ? "cursor-default bg-muted/35" : ""
                }`}
              />
            </div>
            <div>
              <div className="mb-2 flex items-end justify-between gap-3">
                <label htmlFor="selection-message" className="text-xs font-bold">
                  Business instructions &amp; catalog{" "}
                  <span className="font-normal text-muted-foreground">
                    (used in Sales Agent mode — works for any shop or brand)
                  </span>
                </label>
                <span className="text-[10px] text-muted-foreground">
                  {customerSelectionMessage.length}/25000
                </span>
              </div>
              <Textarea
                id="selection-message"
                data-testid="input-customer-selection-message"
                value={customerSelectionMessage}
                readOnly={!ownerOnly}
                onChange={(event) => {
                  setCustomerSelectionMessage(event.target.value.slice(0, 25000));
                  setDirty(true);
                }}
                maxLength={25000}
                className={`min-h-[180px] resize-y bg-background text-sm leading-6 ${
                  !ownerOnly ? "cursor-default bg-muted/35" : ""
                }`}
              />
              <button
                type="button"
                data-testid="button-copy-selection-message"
                onClick={copyMessage}
                className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                Copy message
              </button>
            </div>
            <div className="flex flex-col justify-between gap-3 border-t border-border/70 pt-5 sm:flex-row sm:items-center">
              <p className="text-[11px] leading-5 text-muted-foreground">
                Changes apply immediately to future WhatsApp conversations.
              </p>
              {ownerOnly && (
                <Button
                  data-testid="button-save-whatsapp-settings"
                  onClick={() => void onSave()}
                  disabled={
                    saveSettings.isPending ||
                    settingsQuery.isLoading ||
                    (!dirty && !apiDirty && !apiKeyInput.trim())
                  }
                  className="min-w-36"
                >
                  {saveSettings.isPending ? (
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="mr-2 h-4 w-4" />
                  )}
                  {saveSettings.isPending ? "Saving…" : "Save settings"}
                </Button>
              )}
            </div>
          </div>
        )}
      </section>

      {ownerOnly && <AccessReview />}
      {ownerQuery.isLoading && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="mt-4 h-20 w-full" />
        </section>
      )}
      {!ownerQuery.isLoading && ownerQuery.data && !ownerOnly && (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-4 text-xs leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          Access approvals are visible to the workspace owner only.
        </div>
      )}
    </div>
  );
}

function AccessReview() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const requests = useListAccessRequests({
    query: { queryKey: getListAccessRequestsQueryKey() },
  });
  const review = useReviewAccessRequest();
  const [emailIntent, setEmailIntent] = useState<EmailReviewIntent | null>(
    getEmailReviewIntent,
  );
  const pending =
    requests.data?.filter((request) => request.status === "pending") || [];
  const emailIntentRequest = emailIntent
    ? pending.find((request) => request.id === emailIntent.id)
    : undefined;
  const clearEmailIntent = () => {
    setEmailIntent(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("accessRequestId");
    url.searchParams.delete("decision");
    window.history.replaceState(window.history.state, "", url.toString());
  };
  const decide = async (id: number, status: "accepted" | "rejected") => {
    try {
      await review.mutateAsync({ id, data: { status } });
      await queryClient.invalidateQueries({
        queryKey: getListAccessRequestsQueryKey(),
      });
      if (emailIntent?.id === id) clearEmailIntent();
      toast({
        title: status === "accepted" ? "Access approved" : "Request declined",
        description: "The access request has been updated.",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Couldn’t update request",
        description: "The request remains unchanged. Try again.",
      });
    }
  };
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-start gap-3 border-b border-border/75 px-5 py-5 md:px-7">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <UserRoundCheck className="h-5 w-5" />
        </div>
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">
            Owner controls
          </div>
          <h2 className="mt-1 font-display text-xl font-bold">
            Dashboard access requests
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Approve only people who should be able to see customer conversations
            and payment claims.
          </p>
        </div>
      </div>
      <div className="p-5 md:p-7">
        {emailIntent && (
          <div
            className="mb-5 rounded-xl border border-primary/20 bg-primary/[.045] p-4"
            aria-live="polite"
          >
            {requests.isLoading ? (
              <p className="text-sm text-muted-foreground">
                Checking the request…
              </p>
            ) : emailIntentRequest ? (
              <>
                <p className="text-sm font-bold">
                  Confirm{" "}
                  {emailIntent.decision === "accepted" ? "approval" : "rejection"}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Email links never change access on their own. Confirm the
                  decision for{" "}
                  <strong className="text-foreground">
                    {emailIntentRequest.email}
                  </strong>{" "}
                  below.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={clearEmailIntent}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant={
                      emailIntent.decision === "rejected"
                        ? "destructive"
                        : "default"
                    }
                    disabled={review.isPending}
                    onClick={() =>
                      void decide(emailIntent.id, emailIntent.decision)
                    }
                  >
                    {review.isPending ? (
                      <LoaderCircle className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : emailIntent.decision === "accepted" ? (
                      <Check className="mr-1.5 h-3.5 w-3.5" />
                    ) : (
                      <X className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Confirm{" "}
                    {emailIntent.decision === "accepted"
                      ? "approval"
                      : "rejection"}
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-xs leading-5 text-muted-foreground">
                  This request is no longer pending or is unavailable. No
                  decision was made from the email link.
                </p>
                <Button variant="outline" size="sm" onClick={clearEmailIntent}>
                  Close
                </Button>
              </div>
            )}
          </div>
        )}
        {requests.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : requests.isError ? (
          <div className="rounded-xl border border-destructive/20 bg-destructive/[.035] p-5 text-center">
            <p className="text-sm font-bold">Couldn’t load access requests</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void requests.refetch()}
              className="mt-3"
            >
              Retry
            </Button>
          </div>
        ) : pending.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/25 px-5 py-8 text-center">
            <ShieldCheck className="mx-auto h-7 w-7 text-primary/60" />
            <p className="mt-3 text-sm font-bold">No requests waiting</p>
            <p className="mt-1 text-xs text-muted-foreground">
              New requests will appear here for your review.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((request) => (
              <article
                key={request.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center"
                data-testid={`card-access-request-${request.id}`}
              >
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-bold"
                    data-testid={`text-access-request-email-${request.id}`}
                  >
                    {request.email}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Requested {prettyDate(request.createdAt)}
                  </p>
                  {request.note && (
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-foreground/75">
                      {request.note}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    data-testid={`button-reject-access-${request.id}`}
                    variant="outline"
                    size="sm"
                    disabled={review.isPending}
                    onClick={() => void decide(request.id, "rejected")}
                    className="text-destructive hover:text-destructive"
                  >
                    <X className="mr-1.5 h-3.5 w-3.5" />
                    Reject
                  </Button>
                  <Button
                    data-testid={`button-accept-access-${request.id}`}
                    size="sm"
                    disabled={review.isPending}
                    onClick={() => void decide(request.id, "accepted")}
                  >
                    <Check className="mr-1.5 h-3.5 w-3.5" />
                    Approve
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
