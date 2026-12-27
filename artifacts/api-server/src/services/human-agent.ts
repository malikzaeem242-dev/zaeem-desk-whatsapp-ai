import { exec, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { desc, eq, sql } from "drizzle-orm";
import {
  db,
  whatsappCommandHistory,
  whatsappHumanCommands,
  type WhatsappCommandHistory,
  type WhatsappHumanCommand,
} from "@workspace/db";
import {
  createOpenAIClient,
  normalizeGeminiModel,
  resolveOpenAIConfig,
} from "@workspace/integrations-openai-ai-server";
import { executeSavedCmdCommand, listAiCallableCmdCommands } from "./cmd-runner";

const execAsync = promisify(exec);

export type AgentActionLog = {
  tool: string;
  label: string;
  status: "completed" | "awaiting_confirmation" | "needs_clarification" | "failed";
  detail: string;
};

export type PendingSensitiveAction = {
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  description: string;
};

export type HumanAgentExecutionResult = {
  historyId: number;
  status:
    | "completed"
    | "needs_clarification"
    | "awaiting_confirmation"
    | "failed"
    | "cancelled";
  summary: string;
  actions: AgentActionLog[];
  pendingAction: PendingSensitiveAction | null;
};

export type WhatsappMessengerBridge = {
  isConnected: () => boolean;
  getOwnerJid: () => string | null;
  sendMessage: (target: string, text: string) => Promise<string>;
};

let whatsappBridge: WhatsappMessengerBridge | null = null;

export function registerWhatsappMessengerBridge(bridge: WhatsappMessengerBridge) {
  whatsappBridge = bridge;
}

export function formatAiProviderError(err: unknown): {
  isQuotaError: boolean;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err || "Unknown AI error");
  const lower = raw.toLowerCase();
  if (
    lower.includes("credit_balance_exhausted") ||
    lower.includes("insufficient_quota") ||
    lower.includes("quota") ||
    lower.includes("resource_exhausted") ||
    /\b429\b/.test(lower)
  ) {
    return {
      isQuotaError: true,
      message:
        "Your Gemini Studio API key reached its rate or quota limit (429). Wait a moment or update your Gemini API key in Settings.",
    };
  }
  if (
    lower.includes("api_key_invalid") ||
    lower.includes("invalid_api_key") ||
    lower.includes("api key not valid") ||
    /\b401\b/.test(lower)
  ) {
    return {
      isQuotaError: false,
      message:
        "The saved Gemini Studio API key is invalid. Please paste a valid AIza... key from Google AI Studio in Settings.",
    };
  }
  return { isQuotaError: false, message: raw };
}

async function tryLocalFallbackTask(
  instruction: string,
  knownSecrets: string[],
): Promise<{ handled: boolean; summary: string; actions: AgentActionLog[] }> {
  const text = instruction.trim();
  const lower = text.toLowerCase();

  const browserMatch = text.match(/(?:open\s+chrome\s+(?:and\s+)?search\s+(?:for\s+)?|search\s+(?:google\s+)?for\s+)(.+)/i);
  if (browserMatch?.[1]) {
    const outcome = await runToolCall(
      "open_browser_search",
      { urlOrQuery: browserMatch[1].replace(/[.?!]+$/, "").trim() },
      { confirmed: false, knownSecrets },
    );
    return {
      handled: true,
      summary: `Opened browser search for "${browserMatch[1].trim()}".`,
      actions: [outcome.actionLog],
    };
  }

  const folderMatch =
    text.match(/create\s+(?:a\s+)?folder\s+(?:named\s+)?["']?([^"'.?!]+)["']?/i) ||
    text.match(/["']?([^"'.?!]+)["']?\s+naam\s+ka\s+folder\s+banao/i);
  if (folderMatch?.[1]) {
    const outcome = await runToolCall(
      "manage_files_and_folders",
      { action: "create_folder", targetPath: folderMatch[1].trim() },
      { confirmed: false, knownSecrets },
    );
    return {
      handled: true,
      summary: `Created folder "${folderMatch[1].trim()}" (${outcome.actionLog.detail}).`,
      actions: [outcome.actionLog],
    };
  }

  if (/(?:check|inspect).*(?:project|files|errors)/i.test(lower)) {
    const outcome = await runToolCall(
      "inspect_project_errors",
      {},
      { confirmed: false, knownSecrets },
    );
    return {
      handled: true,
      summary: `Inspected project files (${outcome.actionLog.detail}).`,
      actions: [outcome.actionLog],
    };
  }

  if (/open\s+(?:my\s+)?(.+?workspace.+|ros\s*2.+)/i.test(lower)) {
    const m = text.match(/open\s+(?:my\s+)?(.+)/i);
    const outcome = await runToolCall(
      "open_folder_or_workspace",
      { targetPath: m?.[1]?.replace(/[.?!]+$/, "").trim() || "ros2" },
      { confirmed: false, knownSecrets },
    );
    return {
      handled: true,
      summary: outcome.clarificationQuestion || `Opened workspace: ${outcome.actionLog.detail}`,
      actions: [outcome.actionLog],
    };
  }

  return { handled: false, summary: "", actions: [] };
}

export function redactSecrets(
  text: string,
  extraSecrets: Array<string | undefined | null> = [],
): string {
  if (!text) return "";
  let clean = text;
  for (const secret of extraSecrets) {
    const trimmed = secret?.trim();
    if (trimmed && trimmed.length >= 6) {
      clean = clean.split(trimmed).join("[REDACTED_API_KEY]");
    }
  }
  clean = clean.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]");
  clean = clean.replace(/\bAQ\.[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]");
  clean = clean.replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_API_KEY]");
  clean = clean.replace(/\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi, "Bearer [REDACTED]");
  return clean;
}

function isSensitiveShellCommand(command: string): string | null {
  const lower = command.toLowerCase();
  const patterns: Array<[RegExp, string]> = [
    [/\b(del|erase|rmdir|rd|rm|remove-item|unlink)\b/i, "Deletes files or directories"],
    [/\b(format|diskpart|bcdedit|reg\s+(delete|add)|net\s+user)\b/i, "Modifies system configuration or disk"],
    [/\b(shutdown|restart-computer|stop-computer|logoff)\b/i, "Shuts down or restarts the system"],
    [/\b(taskkill|stop-process)\b/i, "Terminates running processes"],
    [/\b(git\s+push\s+--force|git\s+reset\s+--hard|git\s+clean\s+-fd)\b/i, "Performs destructive Git operation"],
  ];
  for (const [regex, reason] of patterns) {
    if (regex.test(lower)) return reason;
  }
  return null;
}

function resolveFriendlyPath(rawPath?: string): string {
  const trimmed = (rawPath || "").trim();
  const home = os.homedir();
  const cwd = process.cwd();
  if (!trimmed || trimmed === ".") return cwd;

  const lower = trimmed.toLowerCase();
  if (lower === "desktop" || lower.startsWith("desktop/") || lower.startsWith("desktop\\")) {
    return path.join(home, "Desktop", trimmed.slice("desktop".length).replace(/^[/\\]+/, ""));
  }
  if (lower === "documents" || lower.startsWith("documents/") || lower.startsWith("documents\\")) {
    return path.join(home, "Documents", trimmed.slice("documents".length).replace(/^[/\\]+/, ""));
  }
  if (lower === "downloads" || lower.startsWith("downloads/") || lower.startsWith("downloads\\")) {
    return path.join(home, "Downloads", trimmed.slice("downloads".length).replace(/^[/\\]+/, ""));
  }
  if (lower === "home" || lower === "~" || lower.startsWith("~/") || lower.startsWith("~\\")) {
    return path.join(home, trimmed.slice(1).replace(/^[/\\]+/, ""));
  }
  if (path.isAbsolute(trimmed)) return path.resolve(trimmed);

  // For single folder names like "University", create on Desktop if Desktop exists, else home/cwd
  const desktopDir = path.join(home, "Desktop");
  if (!trimmed.includes("/") && !trimmed.includes("\\") && fs.existsSync(desktopDir)) {
    return path.join(desktopDir, trimmed);
  }
  return path.resolve(cwd, trimmed);
}

function findMatchingWorkspace(query: string): string | null {
  const needle = query.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const home = os.homedir();
  const roots = [
    process.cwd(),
    path.join(home, "Desktop"),
    path.join(home, "Documents"),
    path.join(home, "Downloads"),
    home,
  ];
  for (const base of roots) {
    if (!fs.existsSync(base)) continue;
    try {
      const entries = fs.readdirSync(base, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const normalized = entry.name.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (
          normalized.includes(needle) ||
          (needle.includes("ros2") && (normalized.includes("ros2") || normalized.includes("rosws")))
        ) {
          return path.join(base, entry.name);
        }
      }
    } catch {}
  }
  return null;
}

function launchDetached(command: string, args: string[]) {
  const child = spawn(command, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
}

export async function listSavedHumanCommands(): Promise<WhatsappHumanCommand[]> {
  return db
    .select()
    .from(whatsappHumanCommands)
    .orderBy(desc(whatsappHumanCommands.updatedAt));
}

export async function listCommandHistory(limit = 50): Promise<WhatsappCommandHistory[]> {
  return db
    .select()
    .from(whatsappCommandHistory)
    .orderBy(desc(whatsappCommandHistory.createdAt))
    .limit(limit);
}

async function runToolCall(
  toolName: string,
  args: Record<string, unknown>,
  options: {
    confirmed: boolean;
    requireConfirmation?: boolean;
    knownSecrets: string[];
  },
): Promise<{
  output: string;
  actionLog: AgentActionLog;
  clarificationQuestion?: string;
  pendingAction?: PendingSensitiveAction;
}> {
  const mustConfirm = options.requireConfirmation !== false;
  if (toolName === "ask_clarification") {
    const question = String(args.question || "Could you clarify what you would like me to do?").trim();
    return {
      output: JSON.stringify({ clarificationRequested: true, question }),
      clarificationQuestion: question,
      actionLog: {
        tool: toolName,
        label: "Requested clarification",
        status: "needs_clarification",
        detail: question,
      },
    };
  }

  if (toolName === "open_browser_search") {
    const rawTarget = String(args.urlOrQuery || "").trim();
    if (!rawTarget) {
      const q = "What website or search query would you like me to open in Chrome?";
      return {
        output: JSON.stringify({ clarificationRequested: true, question: q }),
        clarificationQuestion: q,
        actionLog: {
          tool: toolName,
          label: "Browser open needs query",
          status: "needs_clarification",
          detail: q,
        },
      };
    }

    const isUrl = /^https?:\/\//i.test(rawTarget) || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(rawTarget);
    const targetUrl = isUrl
      ? /^https?:\/\//i.test(rawTarget)
        ? rawTarget
        : `https://${rawTarget}`
      : `https://www.google.com/search?q=${encodeURIComponent(rawTarget)}`;

    try {
      if (process.platform === "win32") {
        const chromePaths = [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          path.join(os.homedir(), "AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"),
        ];
        const chromeExe = chromePaths.find((p) => fs.existsSync(p));
        if (chromeExe) {
          launchDetached(chromeExe, [targetUrl]);
        } else {
          launchDetached("cmd", ["/c", "start", "", targetUrl]);
        }
      } else {
        launchDetached("xdg-open", [targetUrl]);
      }

      return {
        output: JSON.stringify({ opened: true, url: targetUrl }),
        actionLog: {
          tool: toolName,
          label: "Opened browser",
          status: "completed",
          detail: targetUrl,
        },
      };
    } catch (err: any) {
      const msg = redactSecrets(err?.message || "Failed to open browser.", options.knownSecrets);
      return {
        output: JSON.stringify({ opened: false, error: msg }),
        actionLog: {
          tool: toolName,
          label: "Browser launch failed",
          status: "failed",
          detail: msg,
        },
      };
    }
  }

  if (toolName === "manage_files_and_folders") {
    const action = String(args.action || "");
    const rawPath = String(args.targetPath || ".");
    const resolvedPath = resolveFriendlyPath(rawPath);

    if (action === "delete_path" && mustConfirm && !options.confirmed) {
      const pending: PendingSensitiveAction = {
        toolName,
        args,
        reason: "Deleting files or folders cannot be easily undone.",
        description: `Delete "${resolvedPath}"`,
      };
      return {
        output: JSON.stringify({ confirmationRequired: true, pending }),
        pendingAction: pending,
        actionLog: {
          tool: toolName,
          label: "Awaiting confirmation to delete",
          status: "awaiting_confirmation",
          detail: resolvedPath,
        },
      };
    }

    try {
      if (action === "create_folder") {
        fs.mkdirSync(resolvedPath, { recursive: true });
        return {
          output: JSON.stringify({ created: true, path: resolvedPath }),
          actionLog: {
            tool: toolName,
            label: "Created folder",
            status: "completed",
            detail: resolvedPath,
          },
        };
      }
      if (action === "list_dir") {
        const dirPath = fs.existsSync(resolvedPath) ? resolvedPath : process.cwd();
        const items = fs.readdirSync(dirPath, { withFileTypes: true }).slice(0, 60).map((e) => ({
          name: e.name,
          type: e.isDirectory() ? "dir" : "file",
        }));
        return {
          output: JSON.stringify({ path: dirPath, items }),
          actionLog: {
            tool: toolName,
            label: "Listed directory",
            status: "completed",
            detail: `${dirPath} (${items.length} entries)`,
          },
        };
      }
      if (action === "read_file") {
        const text = fs.readFileSync(resolvedPath, "utf8").slice(0, 12000);
        const safeText = redactSecrets(text, options.knownSecrets);
        return {
          output: JSON.stringify({ path: resolvedPath, content: safeText }),
          actionLog: {
            tool: toolName,
            label: "Read file",
            status: "completed",
            detail: resolvedPath,
          },
        };
      }
      if (action === "write_file") {
        const fileContent = String(args.content || "");
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
        fs.writeFileSync(resolvedPath, fileContent, "utf8");
        return {
          output: JSON.stringify({ written: true, path: resolvedPath }),
          actionLog: {
            tool: toolName,
            label: "Wrote file",
            status: "completed",
            detail: resolvedPath,
          },
        };
      }
      if (action === "delete_path") {
        fs.rmSync(resolvedPath, { recursive: true, force: true });
        return {
          output: JSON.stringify({ deleted: true, path: resolvedPath }),
          actionLog: {
            tool: toolName,
            label: "Deleted path",
            status: "completed",
            detail: resolvedPath,
          },
        };
      }
      return {
        output: JSON.stringify({ error: `Unsupported file action: ${action}` }),
        actionLog: {
          tool: toolName,
          label: "Unknown file action",
          status: "failed",
          detail: action,
        },
      };
    } catch (err: any) {
      const msg = redactSecrets(err?.message || "Filesystem error", options.knownSecrets);
      return {
        output: JSON.stringify({ error: msg }),
        actionLog: {
          tool: toolName,
          label: "Filesystem action failed",
          status: "failed",
          detail: msg,
        },
      };
    }
  }

  if (toolName === "open_folder_or_workspace") {
    const query = String(args.targetPath || "").trim();
    const openIn = String(args.openIn || "explorer").toLowerCase();
    let target = fs.existsSync(query) ? path.resolve(query) : findMatchingWorkspace(query);

    if (!target) {
      const candidate = resolveFriendlyPath(query);
      if (fs.existsSync(candidate)) target = candidate;
    }

    if (!target) {
      const question = `I couldn't find "${query}" automatically. Which folder path should I open?`;
      return {
        output: JSON.stringify({ clarificationRequested: true, question }),
        clarificationQuestion: question,
        actionLog: {
          tool: toolName,
          label: "Workspace path unclear",
          status: "needs_clarification",
          detail: query,
        },
      };
    }

    try {
      if (process.platform === "win32") {
        if (openIn === "vscode") {
          launchDetached("cmd", ["/c", "code", target]);
        } else {
          launchDetached("explorer.exe", [target]);
        }
      } else {
        launchDetached("xdg-open", [target]);
      }
      return {
        output: JSON.stringify({ opened: true, path: target, openIn }),
        actionLog: {
          tool: toolName,
          label: `Opened in ${openIn}`,
          status: "completed",
          detail: target,
        },
      };
    } catch (err: any) {
      const msg = redactSecrets(err?.message || "Failed to open folder", options.knownSecrets);
      return {
        output: JSON.stringify({ opened: false, error: msg }),
        actionLog: {
          tool: toolName,
          label: "Failed to open workspace",
          status: "failed",
          detail: msg,
        },
      };
    }
  }

  if (toolName === "inspect_project_errors") {
    const rawDir = String(args.projectPath || "").trim();
    const targetDir = rawDir
      ? (fs.existsSync(rawDir) ? path.resolve(rawDir) : findMatchingWorkspace(rawDir) || resolveFriendlyPath(rawDir))
      : process.cwd();

    if (!fs.existsSync(targetDir)) {
      const question = `I couldn't locate "${rawDir}". Which project folder should I inspect?`;
      return {
        output: JSON.stringify({ clarificationRequested: true, question }),
        clarificationQuestion: question,
        actionLog: {
          tool: toolName,
          label: "Project folder not found",
          status: "needs_clarification",
          detail: targetDir,
        },
      };
    }

    const entries = fs.readdirSync(targetDir, { withFileTypes: true }).slice(0, 40).map((e) => e.name);
    let checkOutput = "";
    if (fs.existsSync(path.join(targetDir, "tsconfig.json"))) {
      try {
        const { stdout, stderr } = await execAsync("npx tsc --noEmit", {
          cwd: targetDir,
          timeout: 20000,
          maxBuffer: 1024 * 1024,
          windowsHide: true,
        });
        checkOutput = [stdout, stderr].filter(Boolean).join("\n") || "TypeScript check passed with 0 errors.";
      } catch (err: any) {
        checkOutput = [err?.stdout, err?.stderr, err?.message].filter(Boolean).join("\n");
      }
    }
    const safeDiag = redactSecrets(checkOutput.slice(0, 6000), options.knownSecrets);
    return {
      output: JSON.stringify({
        projectPath: targetDir,
        topLevelEntries: entries,
        diagnostics: safeDiag || "No tsconfig.json found; listed top-level project files.",
      }),
      actionLog: {
        tool: toolName,
        label: "Inspected project files",
        status: "completed",
        detail: targetDir,
      },
    };
  }

  if (toolName === "run_shell_command") {
    const command = String(args.command || "").trim();
    const shell = String(args.shell || "cmd").toLowerCase() === "powershell" ? "powershell" : "cmd";
    const cwd = args.cwd ? resolveFriendlyPath(String(args.cwd)) : process.cwd();
    const reason = String(args.reason || "Execute user-requested task").trim();
    if (!command) {
      return {
        output: JSON.stringify({ error: "No command supplied." }),
        actionLog: {
          tool: toolName,
          label: "Empty shell command",
          status: "failed",
          detail: "No command",
        },
      };
    }

    const sensitiveReason = isSensitiveShellCommand(command);
    if (sensitiveReason && mustConfirm && !options.confirmed) {
      const pending: PendingSensitiveAction = {
        toolName,
        args,
        reason: sensitiveReason,
        description: `Run ${shell.toUpperCase()} command: ${command}`,
      };
      return {
        output: JSON.stringify({ confirmationRequired: true, pending }),
        pendingAction: pending,
        actionLog: {
          tool: toolName,
          label: "Awaiting confirmation for command",
          status: "awaiting_confirmation",
          detail: command,
        },
      };
    }

    try {
      const execCmd =
        shell === "powershell"
          ? `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(command, "utf16le").toString("base64")}`
          : command;
      const { stdout, stderr } = await execAsync(execCmd, {
        cwd: fs.existsSync(cwd) ? cwd : process.cwd(),
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
      const out = redactSecrets(
        [stdout, stderr].filter(Boolean).join("\n").trim().slice(0, 6000) || "(Completed with no output)",
        options.knownSecrets,
      );
      return {
        output: JSON.stringify({ exitCode: 0, shell, output: out, reason }),
        actionLog: {
          tool: toolName,
          label: `Executed ${shell.toUpperCase()}`,
          status: "completed",
          detail: `${command} -> exit 0`,
        },
      };
    } catch (err: any) {
      const out = redactSecrets(
        [err?.stdout, err?.stderr, err?.message].filter(Boolean).join("\n").trim().slice(0, 6000),
        options.knownSecrets,
      );
      return {
        output: JSON.stringify({ exitCode: err?.code ?? 1, shell, output: out }),
        actionLog: {
          tool: toolName,
          label: `${shell.toUpperCase()} exited with error`,
          status: "failed",
          detail: `${command} -> exit ${err?.code ?? 1}`,
        },
      };
    }
  }

  if (toolName === "save_human_command") {
    const title = String(args.title || "Saved Task").trim().slice(0, 160);
    const instruction = String(args.instruction || "").trim().slice(0, 4000);
    const category = String(args.category || "general").trim().slice(0, 60);
    if (!instruction) {
      const q = "Which instruction would you like me to save for future use?";
      return {
        output: JSON.stringify({ clarificationRequested: true, question: q }),
        clarificationQuestion: q,
        actionLog: {
          tool: toolName,
          label: "Missing instruction to save",
          status: "needs_clarification",
          detail: q,
        },
      };
    }
    const [saved] = await db
      .insert(whatsappHumanCommands)
      .values({ title, instruction, category })
      .returning();
    return {
      output: JSON.stringify({ saved: true, id: saved.id, title: saved.title, instruction: saved.instruction }),
      actionLog: {
        tool: toolName,
        label: "Saved human command",
        status: "completed",
        detail: `${saved.title}`,
      },
    };
  }

  if (toolName === "list_saved_commands") {
    const [humanCmds, cmdCmds] = await Promise.all([
      listSavedHumanCommands(),
      listAiCallableCmdCommands(),
    ]);
    return {
      output: JSON.stringify({
        humanCommands: humanCmds.filter((c) => c.enabled).map((c) => ({
          id: c.id,
          title: c.title,
          instruction: c.instruction,
          category: c.category,
        })),
        savedCmdCommands: cmdCmds.map((c) => ({
          id: c.id,
          name: c.name,
          trigger: c.trigger,
          description: c.description,
        })),
      }),
      actionLog: {
        tool: toolName,
        label: "Loaded saved commands",
        status: "completed",
        detail: `${humanCmds.length} human, ${cmdCmds.length} CMD`,
      },
    };
  }

  if (toolName === "run_saved_cmd_command") {
    const commandId = Number(args.commandId);
    const aiCommands = await listAiCallableCmdCommands();
    const target = aiCommands.find((c) => c.id === commandId);
    if (!target) {
      return {
        output: JSON.stringify({ error: `Saved CMD command ${commandId} not found or disabled.` }),
        actionLog: {
          tool: toolName,
          label: "Saved CMD command missing",
          status: "failed",
          detail: `id=${commandId}`,
        },
      };
    }
    const runRes = await executeSavedCmdCommand(target);
    return {
      output: JSON.stringify({
        ...runRes,
        output: redactSecrets(runRes.output, options.knownSecrets),
      }),
      actionLog: {
        tool: toolName,
        label: `Ran saved CMD "${target.name}"`,
        status: runRes.exitCode === 0 ? "completed" : "failed",
        detail: `exit ${runRes.exitCode}`,
      },
    };
  }

  if (toolName === "send_whatsapp_update") {
    const message = String(args.message || "").trim();
    const recipient = String(args.recipient || "owner").trim();
    const isOwnerTarget =
      !recipient || recipient.toLowerCase() === "owner" || recipient.toLowerCase() === "me";

    if (!isOwnerTarget && mustConfirm && !options.confirmed) {
      const pending: PendingSensitiveAction = {
        toolName,
        args,
        reason: "Sending a WhatsApp message to another contact requires confirmation.",
        description: `Send WhatsApp message to ${recipient}: "${message.slice(0, 120)}"`,
      };
      return {
        output: JSON.stringify({ confirmationRequired: true, pending }),
        pendingAction: pending,
        actionLog: {
          tool: toolName,
          label: "Awaiting confirmation for WhatsApp send",
          status: "awaiting_confirmation",
          detail: recipient,
        },
      };
    }

    if (!whatsappBridge || !whatsappBridge.isConnected()) {
      return {
        output: JSON.stringify({ sent: false, error: "WhatsApp is not connected right now." }),
        actionLog: {
          tool: toolName,
          label: "WhatsApp not connected",
          status: "failed",
          detail: "Scan QR code to connect WhatsApp first.",
        },
      };
    }

    const target = isOwnerTarget ? whatsappBridge.getOwnerJid() || "" : recipient;
    if (!target) {
      return {
        output: JSON.stringify({ sent: false, error: "Owner WhatsApp JID is unavailable." }),
        actionLog: {
          tool: toolName,
          label: "Missing WhatsApp recipient",
          status: "failed",
          detail: "No owner JID",
        },
      };
    }

    try {
      const safeMsg = redactSecrets(message, options.knownSecrets);
      const sentTo = await whatsappBridge.sendMessage(target, safeMsg);
      return {
        output: JSON.stringify({ sent: true, recipient: sentTo }),
        actionLog: {
          tool: toolName,
          label: "Sent WhatsApp update",
          status: "completed",
          detail: sentTo,
        },
      };
    } catch (err: any) {
      const msg = redactSecrets(err?.message || "Failed to send WhatsApp message", options.knownSecrets);
      return {
        output: JSON.stringify({ sent: false, error: msg }),
        actionLog: {
          tool: toolName,
          label: "WhatsApp send failed",
          status: "failed",
          detail: msg,
        },
      };
    }
  }

  return {
    output: JSON.stringify({ error: `Unknown tool: ${toolName}` }),
    actionLog: {
      tool: toolName,
      label: "Unknown tool",
      status: "failed",
      detail: toolName,
    },
  };
}

const HUMAN_AGENT_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "ask_clarification",
      description:
        "Ask the user a clear follow-up question when an instruction is ambiguous or missing critical details (such as which file, folder, or recipient).",
      parameters: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: "The clarifying question in the user's language (English or Roman Urdu).",
          },
        },
        required: ["question"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "open_browser_search",
      description: "Open Chrome or the system browser with a URL or Google search query.",
      parameters: {
        type: "object",
        properties: {
          urlOrQuery: {
            type: "string",
            description: "URL or search keywords (e.g. 'robotics projects').",
          },
        },
        required: ["urlOrQuery"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "manage_files_and_folders",
      description:
        "Create folders, list directories, read or write files, or delete files/folders (deletion automatically triggers confirmation).",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["create_folder", "list_dir", "read_file", "write_file", "delete_path"],
          },
          targetPath: {
            type: "string",
            description: "Path or folder name (supports Desktop/..., Documents/..., or folder name).",
          },
          content: {
            type: "string",
            description: "File content when action is write_file.",
          },
        },
        required: ["action", "targetPath"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "open_folder_or_workspace",
      description: "Find and open a local folder or workspace (such as a ROS 2 workspace) in Explorer or VS Code.",
      parameters: {
        type: "object",
        properties: {
          targetPath: { type: "string" },
          openIn: { type: "string", enum: ["explorer", "vscode"] },
        },
        required: ["targetPath"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "inspect_project_errors",
      description: "Inspect project files and run diagnostics/typechecks to explain errors.",
      parameters: {
        type: "object",
        properties: {
          projectPath: {
            type: "string",
            description: "Project folder path or name (leave empty for current workspace).",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "run_shell_command",
      description:
        "Execute any Windows CMD or PowerShell command on the user's PC (launch apps, check system info, control audio/processes/network/files, run scripts, etc.) to fulfill Jarvis instructions.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "The CMD or PowerShell command to execute." },
          shell: { type: "string", enum: ["cmd", "powershell"], description: "Use 'cmd' for Windows CMD or 'powershell' for PowerShell automation." },
          cwd: { type: "string", description: "Optional working directory." },
          reason: { type: "string", description: "Why this command is being run." },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "save_human_command",
      description: "Save a natural-language human instruction into Saved Human Commands for future reuse.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          instruction: { type: "string" },
          category: { type: "string" },
        },
        required: ["title", "instruction"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_saved_commands",
      description: "List all saved Human Commands and saved CMD commands.",
      parameters: {
        type: "object",
        properties: {
          filter: {
            type: "string",
            description: "Optional filter keyword.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "run_saved_cmd_command",
      description: "Execute one of the owner's saved CMD commands by its numeric commandId.",
      parameters: {
        type: "object",
        properties: { commandId: { type: "integer" } },
        required: ["commandId"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "send_whatsapp_update",
      description: "Send a WhatsApp message/update to the owner ('owner') or a specified number.",
      parameters: {
        type: "object",
        properties: {
          message: { type: "string" },
          recipient: { type: "string", description: "'owner' for user's own WhatsApp, or phone number." },
        },
        required: ["message"],
      },
    },
  },
];

export async function runHumanCommandAgent(params: {
  instruction: string;
  source: "app" | "whatsapp";
  senderRef?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  existingHistoryId?: number;
  apiKey?: string;
  baseURL?: string;
  model?: string;
  customInstructions?: string;
  saveTitle?: string;
  allowPcControl?: boolean;
  requireConfirmation?: boolean;
}): Promise<HumanAgentExecutionResult> {
  const { apiKey, baseURL } = resolveOpenAIConfig({
    apiKey: params.apiKey,
    baseURL: params.baseURL,
  });
  const knownSecrets = [apiKey, process.env.OPENAI_API_KEY || ""];
  const safeInstruction = redactSecrets(params.instruction, knownSecrets);

  if (params.saveTitle?.trim()) {
    await db.insert(whatsappHumanCommands).values({
      title: params.saveTitle.trim().slice(0, 160),
      instruction: safeInstruction.slice(0, 4000),
      category: "saved",
    });
  }

  let historyRecord: WhatsappCommandHistory | undefined;
  if (params.existingHistoryId) {
    const [existing] = await db
      .select()
      .from(whatsappCommandHistory)
      .where(eq(whatsappCommandHistory.id, params.existingHistoryId))
      .limit(1);
    historyRecord = existing;
  }

  if (!historyRecord) {
    const [created] = await db
      .insert(whatsappCommandHistory)
      .values({
        source: params.source,
        senderRef: params.senderRef || "owner",
        instruction: safeInstruction,
        status: "running",
        summary: "",
        actionsJson: "[]",
      })
      .returning();
    historyRecord = created;
  }

  if (!apiKey) {
    const summary =
      "No AI API key is configured yet. Please add your OpenAI API key in Settings so Zaeem Desk can understand and execute human commands.";
    await db
      .update(whatsappCommandHistory)
      .set({ status: "failed", summary })
      .where(eq(whatsappCommandHistory.id, historyRecord.id));
    return {
      historyId: historyRecord.id,
      status: "failed",
      summary,
      actions: [],
      pendingAction: null,
    };
  }

  const [savedHumans, savedCmds] = await Promise.all([
    listSavedHumanCommands(),
    listAiCallableCmdCommands(),
  ]);

  const savedContext = [
    savedHumans.filter((h) => h.enabled).length > 0
      ? `SAVED HUMAN COMMANDS:\n${savedHumans
          .filter((h) => h.enabled)
          .slice(0, 20)
          .map((h) => `- [${h.id}] ${h.title}: "${h.instruction}"`)
          .join("\n")}`
      : "",
    savedCmds.length > 0
      ? `SAVED CMD COMMANDS:\n${savedCmds
          .map((c) => `- [cmdId=${c.id}] ${c.name} (trigger=${c.trigger || "auto"}): ${c.description || c.command}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const canControlPc = params.allowPcControl !== false;
  const requireConfirmation = params.requireConfirmation !== false;
  const activeTools = canControlPc
    ? HUMAN_AGENT_TOOLS
    : HUMAN_AGENT_TOOLS.filter((t) => t.function.name === "ask_clarification");

  const systemPrompt = canControlPc
    ? `You are JARVIS (Zaeem Desk AI), Zaeem's personal desktop and WhatsApp AI agent running on his Windows PC (${process.platform}).
- You have full authorized control over Zaeem's computer via Windows CMD (\`run_shell_command\` with \`shell: "cmd"\`), PowerShell (\`shell: "powershell"\`), browser, files/folders, workspace, and WhatsApp tools.
- Understand natural human instructions in English, Urdu, or Roman Urdu (e.g., "Chrome kholo", "PC ki battery aur RAM check karo", "Notepad open karo", "Volume mute karo", "Desktop pe folder banao", "ipconfig chala ke IP batao").
- Think like Jarvis: plan the right CMD/PowerShell commands or desktop tools to actually perform the action on the PC, run them, and report the real result clearly and concisely.
- For launching GUI apps in CMD/PowerShell, use non-blocking commands like \`start "" notepad\` or PowerShell \`Start-Process\` so the shell returns immediately instead of hanging.
- If an instruction is unclear or missing required details, call \`ask_clarification\`.
- Never reveal or echo API keys or secrets.
- Workspace CWD: ${process.cwd()}
${savedContext ? `\n${savedContext}` : ""}
${params.customInstructions?.trim() ? `\nOWNER INSTRUCTIONS:\n${params.customInstructions.trim()}` : ""}`
    : `You are Zaeem Desk AI replying to an external WhatsApp contact.
- Reply helpfully, politely, and intelligently in English, Urdu, or Roman Urdu.
- Do NOT claim to run computer commands for unauthorized external contacts.
${params.customInstructions?.trim() ? `\nOWNER INSTRUCTIONS:\n${params.customInstructions.trim()}` : ""}`;

  const client = createOpenAIClient({ apiKey, baseURL });
  const model = normalizeGeminiModel(params.model);

  const messages: any[] = [
    { role: "system", content: systemPrompt },
    ...(params.history || []),
    ...(historyRecord && params.existingHistoryId && historyRecord.summary
      ? [
          { role: "assistant", content: historyRecord.summary },
          { role: "user", content: safeInstruction },
        ]
      : [{ role: "user", content: safeInstruction }]),
  ];

  const actions: AgentActionLog[] = [];
  let pendingAction: PendingSensitiveAction | null = null;
  let finalStatus: HumanAgentExecutionResult["status"] = "completed";
  let finalSummary = "";

  try {
    let completion = await client.chat.completions.create({
      model,
      max_tokens: 1200,
      messages,
      tools: activeTools,
    });

    for (let round = 0; round < 6; round += 1) {
      const assistantMessage = completion.choices[0]?.message;
      const toolCalls = assistantMessage?.tool_calls;
      if (!toolCalls || toolCalls.length === 0) {
        finalSummary = redactSecrets(assistantMessage?.content || "", knownSecrets);
        break;
      }

      messages.push(assistantMessage);

      for (const call of toolCalls) {
        if (call.type !== "function") continue;
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(call.function.arguments || "{}");
        } catch {}

        const outcome = await runToolCall(call.function.name, parsedArgs, {
          confirmed: false,
          requireConfirmation,
          knownSecrets,
        });
        actions.push(outcome.actionLog);

        if (outcome.clarificationQuestion) {
          finalStatus = "needs_clarification";
          finalSummary = outcome.clarificationQuestion;
          break;
        }
        if (outcome.pendingAction) {
          finalStatus = "awaiting_confirmation";
          pendingAction = outcome.pendingAction;
          finalSummary = `Confirmation required before executing: ${outcome.pendingAction.description} (${outcome.pendingAction.reason}). Confirm to proceed or cancel.`;
          break;
        }

        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: outcome.output,
        });
      }

      if (
        finalStatus === "needs_clarification" ||
        finalStatus === "awaiting_confirmation"
      ) {
        break;
      }

      completion = await client.chat.completions.create({
        model,
        max_tokens: 1200,
        messages,
        tools: activeTools,
      });
    }

    if (!finalSummary) {
      finalSummary = redactSecrets(
        completion.choices[0]?.message?.content || "Task completed.",
        knownSecrets,
      );
    }
  } catch (err: any) {
    const formatted = formatAiProviderError(err);
    if (formatted.isQuotaError) {
      const fallback = await tryLocalFallbackTask(safeInstruction, knownSecrets);
      if (fallback.handled) {
        actions.push(...fallback.actions);
        finalStatus = "completed";
        finalSummary = `${fallback.summary}\n\n(Executed via local fallback — ${formatted.message})`;
      } else {
        finalStatus = "failed";
        finalSummary = redactSecrets(formatted.message, knownSecrets);
      }
    } else {
      finalStatus = "failed";
      finalSummary = redactSecrets(formatted.message, knownSecrets);
    }
  }

  await db
    .update(whatsappCommandHistory)
    .set({
      status: finalStatus,
      summary: finalSummary,
      actionsJson: JSON.stringify(actions),
      pendingActionJson: pendingAction ? JSON.stringify(pendingAction) : null,
    })
    .where(eq(whatsappCommandHistory.id, historyRecord.id));

  return {
    historyId: historyRecord.id,
    status: finalStatus,
    summary: finalSummary,
    actions,
    pendingAction,
  };
}

export async function confirmPendingHumanAction(params: {
  historyId: number;
  decision: "confirm" | "cancel";
  apiKey?: string;
}): Promise<HumanAgentExecutionResult> {
  const [record] = await db
    .select()
    .from(whatsappCommandHistory)
    .where(eq(whatsappCommandHistory.id, params.historyId))
    .limit(1);

  if (!record) {
    throw new Error("Command history record not found.");
  }

  let existingActions: AgentActionLog[] = [];
  try {
    existingActions = JSON.parse(record.actionsJson || "[]");
  } catch {}

  if (params.decision === "cancel" || !record.pendingActionJson) {
    const summary = "Action cancelled by user.";
    await db
      .update(whatsappCommandHistory)
      .set({ status: "cancelled", summary, pendingActionJson: null })
      .where(eq(whatsappCommandHistory.id, record.id));
    return {
      historyId: record.id,
      status: "cancelled",
      summary,
      actions: existingActions,
      pendingAction: null,
    };
  }

  const pending = JSON.parse(record.pendingActionJson) as PendingSensitiveAction;
  const knownSecrets = [params.apiKey || "", process.env.OPENAI_API_KEY || ""];
  const outcome = await runToolCall(pending.toolName, pending.args, {
    confirmed: true,
    knownSecrets,
  });

  const actions = [...existingActions, outcome.actionLog];
  const status = outcome.actionLog.status === "failed" ? "failed" : "completed";
  const summary =
    status === "completed"
      ? `Confirmed & completed: ${pending.description}\n${outcome.actionLog.detail}`
      : `Confirmed action failed: ${outcome.actionLog.detail}`;

  await db
    .update(whatsappCommandHistory)
    .set({
      status,
      summary,
      actionsJson: JSON.stringify(actions),
      pendingActionJson: null,
    })
    .where(eq(whatsappCommandHistory.id, record.id));

  return {
    historyId: record.id,
    status,
    summary,
    actions,
    pendingAction: null,
  };
}

export async function incrementHumanCommandUsage(id: number) {
  await db
    .update(whatsappHumanCommands)
    .set({
      useCount: sql`${whatsappHumanCommands.useCount} + 1`,
      lastUsedAt: new Date(),
    })
    .where(eq(whatsappHumanCommands.id, id));
}
