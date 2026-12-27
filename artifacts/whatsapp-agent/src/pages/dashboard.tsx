import {
  getGetWhatsappStatsQueryKey,
  getListWhatsappConversationsQueryKey,
  getGetCurrentOwnerQueryKey,
  getGetWhatsappSettingsQueryKey,
  useGetCurrentOwner,
  useGetWhatsappSettings,
  useGetWhatsappStats,
  useListWhatsappConversations,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDistanceToNow } from "date-fns";
import { MessageSquare, Activity, Zap, XCircle, Smartphone, RefreshCw, PauseCircle, PlayCircle, BotOff, Bot, ShieldCheck, KeyRound } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function useQRCode() {
  const [qr, setQr] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`${BASE}/api/whatsapp/qr`);
      if (res.ok) {
        const data = await res.json();
        setQr(data.qr || null);
        setConnected(data.connected || false);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    poll();
    const interval = setInterval(poll, 3000);
    return () => clearInterval(interval);
  }, [poll]);

  return { qr, connected, loading };
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: stats, isLoading: statsLoading } = useGetWhatsappStats({
    query: {
      queryKey: getGetWhatsappStatsQueryKey(),
      refetchInterval: 3000,
    },
  });
  const { data: conversations, isLoading: convLoading } = useListWhatsappConversations({
    query: {
      queryKey: getListWhatsappConversationsQueryKey(),
      refetchInterval: 5000,
    },
  });
  const ownerQuery = useGetCurrentOwner({ query: { queryKey: getGetCurrentOwnerQueryKey(), retry: false } });
  const settingsQuery = useGetWhatsappSettings({ query: { queryKey: getGetWhatsappSettingsQueryKey(), retry: false } });
  const canManageAgent = ownerQuery.data?.isOwner === true;
  const hasApiKey = settingsQuery.data?.hasApiKey ?? false;
  const { qr, connected, loading: qrLoading } = useQRCode();
  const [togglingAi, setTogglingAi] = useState(false);

  const aiEnabled = stats?.aiMode ?? true;

  const toggleAi = async () => {
    setTogglingAi(true);
    try {
      await fetch(`${BASE}/api/whatsapp/ai-mode`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !aiEnabled }),
      });
      await queryClient.invalidateQueries();
      toast({
        title: !aiEnabled ? "AI Turned On" : "AI Turned Off",
        description: !aiEnabled
          ? "The AI assistant is now active and will reply to messages."
          : "The AI assistant has been paused. Messages won't get auto-replies.",
      });
    } catch {
      toast({ variant: "destructive", title: "Error", description: "Failed to toggle AI. Please try again." });
    } finally {
      setTogglingAi(false);
    }
  };

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto w-full space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground mt-1">Live overview of your WhatsApp AI Agent.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {statsLoading ? (
            <Skeleton className="w-32 h-8 rounded-full" />
          ) : (
            <div className={`flex items-center w-fit gap-2 px-4 py-1.5 rounded-full text-sm font-medium border shadow-sm ${connected ? "bg-primary/10 text-primary border-primary/20" : "bg-destructive/10 text-destructive border-destructive/20"}`}>
              {connected ? (
                <>
                  <div className="w-2 h-2 rounded-full bg-primary animate-[pulse_2s_cubic-bezier(0.4,0,0.6,1)_infinite]" />
                  Connected
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4" />
                  Not Connected
                </>
              )}
            </div>
          )}
          {connected && !statsLoading && (
            <div className={`flex items-center w-fit gap-2 px-4 py-1.5 rounded-full text-sm font-medium border shadow-sm ${aiEnabled ? "bg-green-500/10 text-green-600 border-green-500/20" : "bg-yellow-500/10 text-yellow-600 border-yellow-500/20"}`}>
              {aiEnabled ? (
                <>
                  <PlayCircle className="w-4 h-4" />
                  AI Active
                </>
              ) : (
                <>
                  <PauseCircle className="w-4 h-4" />
                  AI Paused — Manual override
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Gemini AI Status Banner */}
      {!settingsQuery.isLoading && (
        <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${hasApiKey ? "border-primary/20 bg-primary/[.05]" : "border-[#e7d7ae] bg-[#f8f1df]"}`}>
          <div className="flex items-center gap-3">
            <KeyRound className={`h-4 w-4 shrink-0 ${hasApiKey ? "text-primary" : "text-[#84672d]"}`} />
            <div>
              <span className="font-bold">
                {hasApiKey
                  ? `Gemini AI Ready (${settingsQuery.data?.aiModel || "gemini-3-flash-preview"} · ${settingsQuery.data?.assistantMode === "sales" ? "Sales Agent" : "Full AI Assistant"})`
                  : "Gemini Studio API Key Required"}
              </span>
              <span className="ml-2 text-muted-foreground">
                {hasApiKey
                  ? "Connected and ready to reply intelligently on WhatsApp."
                  : "Add your Google AI Studio Gemini key in Settings so WhatsApp replies work intelligently."}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <Link href="/settings" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
              <KeyRound className="h-3.5 w-3.5" />
              {hasApiKey ? "Gemini Key & Settings" : "Add Gemini Key"}
            </Link>
          </div>
        </div>
      )}

      {/* Manual AI Toggle */}
      {connected && canManageAgent && (
        <Card className={`shadow-md border-2 ${aiEnabled ? "border-green-500/30 bg-green-500/5" : "border-destructive/30 bg-destructive/5"}`}>
          <CardContent className="p-6">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm ${aiEnabled ? "bg-green-500/15" : "bg-destructive/15"}`}>
                  {aiEnabled ? (
                    <Bot className="w-7 h-7 text-green-600" />
                  ) : (
                    <BotOff className="w-7 h-7 text-destructive" />
                  )}
                </div>
                <div>
                  <p className="text-lg font-bold">
                    AI Assistant is{" "}
                    <span className={aiEnabled ? "text-green-600" : "text-destructive"}>
                      {aiEnabled ? "ON" : "OFF"}
                    </span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {aiEnabled
                      ? "The AI is actively replying to incoming messages."
                      : "The AI is paused. Incoming messages won't get auto-replies."}
                  </p>
                </div>
              </div>
              <Button
                size="lg"
                onClick={toggleAi}
                disabled={togglingAi || statsLoading}
                className={`min-w-[140px] text-base font-semibold shadow-sm transition-all ${
                  aiEnabled
                    ? "bg-destructive hover:bg-destructive/90 text-white"
                    : "bg-green-600 hover:bg-green-700 text-white"
                }`}
              >
                {togglingAi ? (
                  <RefreshCw className="w-4 h-4 animate-spin mr-2" />
                ) : aiEnabled ? (
                  <BotOff className="w-4 h-4 mr-2" />
                ) : (
                  <Bot className="w-4 h-4 mr-2" />
                )}
                {togglingAi ? "Updating..." : aiEnabled ? "Turn AI Off" : "Turn AI On"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {connected && !canManageAgent && (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          The AI is {aiEnabled ? "active" : "paused"}. Only the workspace owner can change its reply mode.
        </div>
      )}

      {!connected && (
        <Card className="border-primary/30 shadow-md overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2">
            <div className="p-6 md:p-8 flex flex-col justify-center space-y-4">
              <div className="flex items-center gap-2 text-primary font-semibold text-lg">
                <Smartphone className="w-5 h-5" />
                Connect Your WhatsApp
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Scan this QR code with your WhatsApp app to connect your account. Your AI agent will then reply to all your incoming messages automatically.
              </p>
              <ol className="space-y-2 text-sm text-muted-foreground">
                <li className="flex gap-2"><span className="font-bold text-foreground">1.</span> Open WhatsApp on your phone</li>
                <li className="flex gap-2"><span className="font-bold text-foreground">2.</span> Tap <strong className="text-foreground">Settings → Linked Devices</strong></li>
                <li className="flex gap-2"><span className="font-bold text-foreground">3.</span> Tap <strong className="text-foreground">Link a Device</strong></li>
                <li className="flex gap-2"><span className="font-bold text-foreground">4.</span> Scan the QR code on the right</li>
              </ol>
              <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-3">
                Once connected and deployed, your agent stays online 24/7 — even when you close this page.
              </p>
            </div>
            <div className="flex items-center justify-center p-8 bg-muted/20 border-l border-border/50">
              {!canManageAgent ? (
                <div className="max-w-[250px] text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-6 w-6" /></div>
                  <p className="mt-3 text-sm font-semibold">Owner setup required</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">WhatsApp connection can only be managed by the workspace owner.</p>
                </div>
              ) : qrLoading ? (
                <div className="w-56 h-56 flex items-center justify-center">
                  <RefreshCw className="w-8 h-8 animate-spin text-muted-foreground" />
                </div>
              ) : qr ? (
                <div className="flex flex-col items-center gap-3">
                  <img src={qr} alt="WhatsApp QR Code" className="w-56 h-56 rounded-xl border-4 border-white shadow-lg" />
                  <p className="text-xs text-muted-foreground">Refreshes automatically</p>
                </div>
              ) : (
                <div className="w-56 h-56 flex flex-col items-center justify-center gap-3 text-center text-muted-foreground">
                  <RefreshCw className="w-8 h-8 animate-spin" />
                  <p className="text-sm">Generating QR code...</p>
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title="Total Conversations" value={stats?.totalConversations} icon={MessageSquare} loading={statsLoading} />
        <StatCard title="Total Messages" value={stats?.totalMessages} icon={Activity} loading={statsLoading} />
        <StatCard title="Messages (24h)" value={stats?.messagesLast24h} icon={MessageSquare} loading={statsLoading} />
        <StatCard title="AI Responses (24h)" value={stats?.aiResponsesLast24h} icon={Zap} loading={statsLoading} />
      </div>

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold">Recent Conversations</h2>
          <Link href="/conversations" className="text-sm text-primary hover:underline font-medium">View all</Link>
        </div>
        <Card className="shadow-sm">
          <div className="divide-y">
            {convLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="p-4 flex items-center gap-4">
                  <Skeleton className="w-10 h-10 rounded-full shrink-0" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="w-32 h-4" />
                    <Skeleton className="w-full max-w-md h-3" />
                  </div>
                </div>
              ))
            ) : conversations?.length === 0 ? (
              <div className="p-12 text-center text-muted-foreground flex flex-col items-center">
                <MessageSquare className="w-12 h-12 mb-3 text-muted-foreground/30" />
                <p>No conversations yet. Scan the QR code above to start!</p>
              </div>
            ) : (
              conversations?.slice(0, 5).map(conv => (
                <Link key={conv.id} href={`/conversations/${conv.id}`} className="flex items-center gap-4 p-4 hover:bg-muted/50 transition-colors block group cursor-pointer">
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium shrink-0">
                    {(conv.contactName?.[0] || conv.phoneNumber[0]).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="font-medium truncate text-foreground group-hover:text-primary transition-colors">{conv.contactName || conv.phoneNumber}</span>
                      <span className="text-xs text-muted-foreground whitespace-nowrap ml-2">
                        {formatDistanceToNow(new Date(conv.lastMessageAt), { addSuffix: true })}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground truncate">{conv.lastMessage || "No messages"}</p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function StatCard({ title, value, icon: Icon, loading }: { title: string, value?: number, icon: any, loading: boolean }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
          <Icon className="w-4 h-4 text-primary" />
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="w-16 h-8" />
        ) : (
          <div className="text-3xl font-bold">{value?.toLocaleString() || 0}</div>
        )}
      </CardContent>
    </Card>
  );
}
