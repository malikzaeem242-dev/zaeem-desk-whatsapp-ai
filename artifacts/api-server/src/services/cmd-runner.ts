import { exec } from "node:child_process";
import { promisify } from "node:util";
import { eq, asc } from "drizzle-orm";
import { db, whatsappCmdCommands, type WhatsappCmdCommand } from "@workspace/db";

const execAsync = promisify(exec);
const MAX_OUTPUT_CHARS = 8000;
const COMMAND_TIMEOUT_MS = 15000;

export type CmdRunResult = {
  commandId: number;
  name: string;
  command: string;
  exitCode: number;
  output: string;
  ranAt: string;
};

function truncateOutput(text: string): string {
  const clean = text.trim();
  if (clean.length <= MAX_OUTPUT_CHARS) return clean;
  return `${clean.slice(0, MAX_OUTPUT_CHARS)}\n...[output truncated]`;
}

export async function listSavedCmdCommands(): Promise<WhatsappCmdCommand[]> {
  return db
    .select()
    .from(whatsappCmdCommands)
    .orderBy(asc(whatsappCmdCommands.id));
}

export async function listAiCallableCmdCommands(): Promise<WhatsappCmdCommand[]> {
  const all = await listSavedCmdCommands();
  return all.filter((cmd) => cmd.enabled && cmd.allowAiTrigger);
}

export async function executeSavedCmdCommand(
  cmd: WhatsappCmdCommand,
): Promise<CmdRunResult> {
  let exitCode = 0;
  let combinedOutput = "";

  try {
    const { stdout, stderr } = await execAsync(cmd.command, {
      timeout: COMMAND_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    combinedOutput = [stdout, stderr].filter(Boolean).join("\n").trim();
  } catch (err: any) {
    exitCode = typeof err?.code === "number" ? err.code : 1;
    const stdout = typeof err?.stdout === "string" ? err.stdout : "";
    const stderr = typeof err?.stderr === "string" ? err.stderr : "";
    const message =
      err?.killed === true
        ? `Command timed out after ${COMMAND_TIMEOUT_MS / 1000}s.`
        : err?.message || "Command failed.";
    combinedOutput = [stdout, stderr, message].filter(Boolean).join("\n").trim();
  }

  const output = truncateOutput(combinedOutput || "(Command completed with no output)");
  const ranAt = new Date();

  await db
    .update(whatsappCmdCommands)
    .set({
      lastOutput: output,
      lastExitCode: exitCode,
      lastRunAt: ranAt,
    })
    .where(eq(whatsappCmdCommands.id, cmd.id));

  return {
    commandId: cmd.id,
    name: cmd.name,
    command: cmd.command,
    exitCode,
    output,
    ranAt: ranAt.toISOString(),
  };
}
