export interface SavedCmdCommand {
  id: number;
  name: string;
  trigger: string;
  command: string;
  description: string;
  enabled: boolean;
  allowAiTrigger: boolean;
  lastOutput: string | null;
  lastExitCode: number | null;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedCmdCommandInput {
  name: string;
  trigger?: string;
  command: string;
  description?: string;
  enabled?: boolean;
  allowAiTrigger?: boolean;
}

export interface CmdRunResult {
  commandId: number;
  name: string;
  command: string;
  exitCode: number;
  output: string;
  ranAt: string;
}

export interface TestApiKeyResult {
  ok: boolean;
  model?: string;
  reply?: string;
  error?: string;
}

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === "string" ? data.error : `HTTP ${res.status}`,
    );
  }
  return data as T;
}

export function fetchCmdCommands(): Promise<SavedCmdCommand[]> {
  return requestJson<SavedCmdCommand[]>("/api/whatsapp/commands");
}

export function createCmdCommand(
  input: SavedCmdCommandInput,
): Promise<SavedCmdCommand> {
  return requestJson<SavedCmdCommand>("/api/whatsapp/commands", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCmdCommand(
  id: number,
  input: Partial<SavedCmdCommandInput>,
): Promise<SavedCmdCommand> {
  return requestJson<SavedCmdCommand>(`/api/whatsapp/commands/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteCmdCommand(id: number): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(
    `/api/whatsapp/commands/${id}`,
    { method: "DELETE" },
  );
}

export function runCmdCommand(id: number): Promise<CmdRunResult> {
  return requestJson<CmdRunResult>(`/api/whatsapp/commands/${id}/run`, {
    method: "POST",
  });
}

export function testAiApiKey(payload: {
  openaiApiKey?: string;
  aiBaseUrl?: string;
  aiModel?: string;
}): Promise<TestApiKeyResult> {
  return requestJson<TestApiKeyResult>("/api/whatsapp/settings/test-key", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface HumanCommand {
  id: number;
  title: string;
  instruction: string;
  category: string;
  requiresConfirmation: boolean;
  enabled: boolean;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HumanCommandInput {
  title: string;
  instruction: string;
  category?: string;
  requiresConfirmation?: boolean;
  enabled?: boolean;
}

export interface HumanAgentActionLog {
  tool: string;
  label: string;
  status: "completed" | "awaiting_confirmation" | "needs_clarification" | "failed";
  detail: string;
}

export interface PendingSensitiveAction {
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  description: string;
}

export interface HumanAgentExecutionResult {
  historyId: number;
  status:
    | "completed"
    | "needs_clarification"
    | "awaiting_confirmation"
    | "failed"
    | "cancelled";
  summary: string;
  actions: HumanAgentActionLog[];
  pendingAction: PendingSensitiveAction | null;
}

export interface HumanCommandHistoryItem {
  id: number;
  source: "app" | "whatsapp" | string;
  senderRef: string;
  instruction: string;
  status: string;
  summary: string;
  actions: HumanAgentActionLog[];
  pendingAction: PendingSensitiveAction | null;
  createdAt: string;
  updatedAt: string;
}

export function fetchHumanCommands(): Promise<HumanCommand[]> {
  return requestJson<HumanCommand[]>("/api/human-commands");
}

export function createHumanCommand(
  input: HumanCommandInput,
): Promise<HumanCommand> {
  return requestJson<HumanCommand>("/api/human-commands", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateHumanCommand(
  id: number,
  input: Partial<HumanCommandInput>,
): Promise<HumanCommand> {
  return requestJson<HumanCommand>(`/api/human-commands/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteHumanCommand(
  id: number,
): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(
    `/api/human-commands/${id}`,
    { method: "DELETE" },
  );
}

export function runHumanCommand(id: number): Promise<HumanAgentExecutionResult> {
  return requestJson<HumanAgentExecutionResult>(`/api/human-commands/${id}/run`, {
    method: "POST",
  });
}

export function executeHumanInstruction(payload: {
  instruction: string;
  historyId?: number;
  saveTitle?: string;
}): Promise<HumanAgentExecutionResult> {
  return requestJson<HumanAgentExecutionResult>("/api/human-commands/execute", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function confirmHumanAction(
  historyId: number,
  decision: "confirm" | "cancel",
): Promise<HumanAgentExecutionResult> {
  return requestJson<HumanAgentExecutionResult>(
    `/api/human-commands/history/${historyId}/confirm`,
    {
      method: "POST",
      body: JSON.stringify({ decision }),
    },
  );
}

export function fetchHumanCommandHistory(): Promise<HumanCommandHistoryItem[]> {
  return requestJson<HumanCommandHistoryItem[]>("/api/human-commands/history");
}

export interface SyncWebsiteResult {
  ok: boolean;
  title?: string;
  pagesScanned?: number;
  productsFound?: number;
  error?: string;
  settings?: Record<string, unknown>;
}

export function syncWebsiteKnowledge(websiteUrl: string): Promise<SyncWebsiteResult> {
  return requestJson<SyncWebsiteResult>("/api/whatsapp/settings/sync-website", {
    method: "POST",
    body: JSON.stringify({ websiteUrl }),
  });
}

