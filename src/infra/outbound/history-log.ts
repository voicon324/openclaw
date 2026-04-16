import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveStateDir } from "../../config/paths.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import { formatErrorMessage } from "../errors.js";

export type OutboundHistoryEvent = "sent" | "failed";

export type OutboundHistoryEntry = {
  timestamp: string;
  event: OutboundHistoryEvent;
  channel: string;
  to: string;
  text: string;
  mediaUrls: string[];
  accountId?: string;
  threadId?: string | number | null;
  messageId?: string;
  error?: string;
  sessionKey?: string;
  agentId?: string;
  isGroup?: boolean;
  groupId?: string;
};

export type RecordOutboundHistoryParams = {
  channel: string;
  to: string;
  text: string;
  success: boolean;
  mediaUrls?: string[];
  accountId?: string;
  threadId?: string | number | null;
  messageId?: string;
  error?: string;
  sessionKey?: string;
  agentId?: string;
  isGroup?: boolean;
  groupId?: string;
};

export type ReadOutboundHistoryOptions = {
  filePath?: string;
  limit?: number;
  channel?: string;
  event?: OutboundHistoryEvent;
  since?: Date | string | number;
};

const OUTBOUND_HISTORY_LOG_FILENAME = "outbound-messages.jsonl";
const log = createSubsystemLogger("outbound/history-log");
const writesByPath = new Map<string, Promise<void>>();

function resolveSinceEpochMs(value?: Date | string | number): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function drainPendingWrite(filePath: string): Promise<void> {
  const resolved = path.resolve(filePath);
  const pending = writesByPath.get(resolved);
  if (pending) {
    await pending.catch(() => undefined);
  }
}

export function resolveOutboundHistoryLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveStateDir(env, os.homedir), "logs", OUTBOUND_HISTORY_LOG_FILENAME);
}

export function buildOutboundHistoryEntry(
  params: RecordOutboundHistoryParams,
): OutboundHistoryEntry {
  return {
    timestamp: new Date().toISOString(),
    event: params.success ? "sent" : "failed",
    channel: params.channel,
    to: params.to,
    text: params.text,
    mediaUrls: params.mediaUrls ?? [],
    accountId: params.accountId,
    threadId: params.threadId,
    messageId: params.messageId,
    error: params.error,
    sessionKey: params.sessionKey,
    agentId: params.agentId,
    isGroup: params.isGroup,
    groupId: params.groupId,
  };
}

export async function appendOutboundHistoryEntry(
  entry: OutboundHistoryEntry,
  opts?: { filePath?: string },
): Promise<void> {
  const resolved = path.resolve(opts?.filePath ?? resolveOutboundHistoryLogPath());
  const prev = writesByPath.get(resolved) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.appendFile(resolved, `${JSON.stringify(entry)}\n`, "utf-8");
    });
  writesByPath.set(resolved, next);
  try {
    await next;
  } finally {
    if (writesByPath.get(resolved) === next) {
      writesByPath.delete(resolved);
    }
  }
}

export async function recordOutboundHistory(params: RecordOutboundHistoryParams): Promise<void> {
  try {
    await appendOutboundHistoryEntry(buildOutboundHistoryEntry(params));
  } catch (err) {
    log.warn(`failed to append outbound history: ${formatErrorMessage(err)}`);
  }
}

export async function readOutboundHistoryEntries(
  opts: ReadOutboundHistoryOptions = {},
): Promise<OutboundHistoryEntry[]> {
  const filePath = path.resolve(opts.filePath ?? resolveOutboundHistoryLogPath());
  await drainPendingWrite(filePath);
  const raw = await fs.readFile(filePath, "utf-8").catch((err: NodeJS.ErrnoException) => {
    if (err?.code === "ENOENT") {
      return "";
    }
    throw err;
  });
  if (!raw.trim()) {
    return [];
  }

  const channel = opts.channel?.trim();
  const event = opts.event;
  const sinceEpochMs = resolveSinceEpochMs(opts.since);
  const limit =
    typeof opts.limit === "number" && Number.isFinite(opts.limit) && opts.limit > 0
      ? Math.floor(opts.limit)
      : undefined;

  const entries = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as OutboundHistoryEntry;
      } catch {
        return null;
      }
    })
    .filter((entry): entry is OutboundHistoryEntry => Boolean(entry))
    .filter((entry) => (!channel ? true : entry.channel === channel))
    .filter((entry) => (!event ? true : entry.event === event))
    .filter((entry) => {
      if (sinceEpochMs === null) {
        return true;
      }
      const timestampMs = Date.parse(entry.timestamp);
      return Number.isFinite(timestampMs) && timestampMs >= sinceEpochMs;
    });

  return limit ? entries.slice(Math.max(0, entries.length - limit)) : entries;
}
