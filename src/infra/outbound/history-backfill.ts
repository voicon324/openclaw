import fs from "node:fs/promises";
import path from "node:path";
import { resolveStateDir } from "../../config/paths.js";
import {
  loadSessionStore,
  resolveDefaultSessionStorePath,
  resolveSessionTranscriptPath,
} from "../../config/sessions.js";
import { readCronRunLogEntries, resolveCronRunLogPath } from "../../cron/run-log.js";
import { loadCronStore, resolveCronStorePath } from "../../cron/store.js";
import { normalizeAgentId } from "../../routing/session-key.js";
import type { OutboundHistoryEntry, OutboundHistoryEvent } from "./history-log.js";

export type OutboundHistoryQueryEntry = OutboundHistoryEntry & {
  source: "log" | "cron" | "session";
  sourceRef?: string;
};

export type OutboundHistoryBackfillOptions = {
  channel?: string;
  to?: string;
  event?: OutboundHistoryEvent;
  since?: Date | string | number;
  contains?: string;
  limit?: number;
  before?: Date | string | number;
  agentId?: string;
};

const DEFAULT_BACKFILL_READ_LIMIT = 500;
const MAX_BACKFILL_READ_LIMIT = 2_000;

function resolveEpochMs(value?: Date | string | number): number | null {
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

export function normalizeHistoryTarget(value?: string, channel?: string): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  if (!trimmed) {
    return undefined;
  }
  if (channel !== "telegram") {
    return trimmed;
  }
  let normalized = trimmed;
  if (normalized.startsWith("telegram:")) {
    normalized = normalized.slice("telegram:".length);
  }
  for (const prefix of ["group:", "direct:", "channel:"]) {
    if (normalized.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length);
    }
  }
  return normalized;
}

export function matchesHistoryTarget(
  entryTo: string | undefined,
  targetTo: string | undefined,
  channel?: string,
): boolean {
  const target = normalizeHistoryTarget(targetTo, channel);
  if (!target) {
    return true;
  }
  const entry = normalizeHistoryTarget(entryTo, channel);
  return entry === target;
}

function resolveBackfillReadLimit(limit?: number): number {
  if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
    return Math.max(DEFAULT_BACKFILL_READ_LIMIT, Math.min(MAX_BACKFILL_READ_LIMIT, limit * 4));
  }
  return DEFAULT_BACKFILL_READ_LIMIT;
}

function filterBackfilledEntries(
  entries: OutboundHistoryQueryEntry[],
  opts: OutboundHistoryBackfillOptions,
): OutboundHistoryQueryEntry[] {
  const sinceEpochMs = resolveEpochMs(opts.since);
  const beforeEpochMs = resolveEpochMs(opts.before);
  const contains = opts.contains?.trim().toLowerCase();
  const targetChannel = opts.channel?.trim().toLowerCase();

  return entries
    .filter((entry) => (!targetChannel ? true : entry.channel === targetChannel))
    .filter((entry) => matchesHistoryTarget(entry.to, opts.to, entry.channel))
    .filter((entry) => {
      const timestampMs = Date.parse(entry.timestamp);
      if (!Number.isFinite(timestampMs)) {
        return false;
      }
      if (sinceEpochMs !== null && timestampMs < sinceEpochMs) {
        return false;
      }
      if (beforeEpochMs !== null && timestampMs >= beforeEpochMs) {
        return false;
      }
      return true;
    })
    .filter((entry) => (!contains ? true : entry.text.toLowerCase().includes(contains)))
    .toSorted((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

async function readCronBackfillEntries(
  opts: OutboundHistoryBackfillOptions,
): Promise<OutboundHistoryQueryEntry[]> {
  if (opts.event === "failed") {
    return [];
  }

  const storePath = resolveCronStorePath(path.join(resolveStateDir(), "cron", "jobs.json"));
  const store = await loadCronStore(storePath);
  const targetChannel = opts.channel?.trim().toLowerCase();
  const targetAgentId = opts.agentId ? normalizeAgentId(opts.agentId) : undefined;
  const readLimit = resolveBackfillReadLimit(opts.limit);
  const entries: OutboundHistoryQueryEntry[] = [];

  for (const job of store.jobs) {
    if (job.delivery?.mode !== "announce") {
      continue;
    }
    const channel = job.delivery.channel?.trim().toLowerCase();
    const to = job.delivery.to?.trim();
    if (!channel || !to) {
      continue;
    }
    if (targetChannel && channel !== targetChannel) {
      continue;
    }
    if (!matchesHistoryTarget(to, opts.to, channel)) {
      continue;
    }
    if (targetAgentId && normalizeAgentId(job.agentId) !== targetAgentId) {
      continue;
    }

    const runLogPath = resolveCronRunLogPath({ storePath, jobId: job.id });
    const runEntries = await readCronRunLogEntries(runLogPath, {
      jobId: job.id,
      limit: readLimit,
    }).catch(() => []);

    for (const runEntry of runEntries) {
      const summary = runEntry.summary?.trim();
      const timestampMs = runEntry.ts;
      if (!summary || !Number.isFinite(timestampMs)) {
        continue;
      }
      if (!(runEntry.delivered === true || runEntry.deliveryStatus === "delivered")) {
        continue;
      }
      entries.push({
        timestamp: new Date(timestampMs).toISOString(),
        event: "sent",
        channel,
        to,
        text: summary,
        mediaUrls: [],
        accountId: job.delivery.accountId,
        error: runEntry.deliveryError ?? runEntry.error,
        sessionKey: runEntry.sessionKey,
        agentId: job.agentId,
        isGroup: channel === "telegram" ? to.startsWith("-") : undefined,
        groupId: channel === "telegram" && to.startsWith("-") ? to : undefined,
        source: "cron",
        sourceRef: job.id,
      });
    }
  }

  return filterBackfilledEntries(entries, opts);
}

function resolveTranscriptTimestamp(record: {
  timestamp?: unknown;
  message?: { timestamp?: unknown };
}): string | null {
  if (typeof record.timestamp === "string") {
    const parsed = Date.parse(record.timestamp);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  const messageTimestamp = record.message?.timestamp;
  if (typeof messageTimestamp === "number" && Number.isFinite(messageTimestamp)) {
    return new Date(messageTimestamp).toISOString();
  }
  return null;
}

function extractAssistantText(record: {
  message?: {
    role?: unknown;
    content?: unknown;
  };
}): string | null {
  if (record.message?.role !== "assistant" || !Array.isArray(record.message.content)) {
    return null;
  }
  const text = record.message.content
    .filter((part): part is { type?: unknown; text?: unknown } => Boolean(part))
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => String(part.text).trim())
    .filter(Boolean)
    .join("\n\n")
    .trim();
  return text || null;
}

async function readSessionBackfillEntries(
  opts: OutboundHistoryBackfillOptions,
): Promise<OutboundHistoryQueryEntry[]> {
  const channel = opts.channel?.trim().toLowerCase();
  const targetTo = opts.to?.trim();
  const agentId = opts.agentId?.trim();
  if (opts.event === "failed" || !channel || !targetTo || !agentId) {
    return [];
  }

  const storePath = resolveDefaultSessionStorePath(agentId);
  const store = loadSessionStore(storePath, { skipCache: true });
  const storeEntries = Object.entries(store)
    .map(([sessionKey, entry]) => ({ sessionKey, entry }))
    .filter(({ entry }) => entry.channel === channel)
    .filter(({ entry }) =>
      [entry.lastTo, entry.deliveryContext?.to, entry.origin?.to].some((candidate) =>
        matchesHistoryTarget(candidate, targetTo, channel),
      ),
    );

  const entries: OutboundHistoryQueryEntry[] = [];
  for (const { sessionKey, entry } of storeEntries) {
    const sessionFile =
      entry.sessionFile ??
      (entry.sessionId
        ? resolveSessionTranscriptPath(entry.sessionId, agentId, entry.lastThreadId)
        : undefined);
    if (!sessionFile) {
      continue;
    }
    const raw = await fs.readFile(sessionFile, "utf-8").catch(() => "");
    if (!raw.trim()) {
      continue;
    }

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      let parsed: {
        type?: unknown;
        timestamp?: unknown;
        message?: {
          role?: unknown;
          timestamp?: unknown;
          content?: unknown;
        };
      } | null = null;
      try {
        parsed = JSON.parse(trimmed) as typeof parsed;
      } catch {
        continue;
      }
      if (!parsed || parsed.type !== "message") {
        continue;
      }
      const text = extractAssistantText(parsed);
      const timestamp = resolveTranscriptTimestamp(parsed);
      if (!text || !timestamp) {
        continue;
      }
      entries.push({
        timestamp,
        event: "sent",
        channel,
        to: entry.lastTo ?? entry.deliveryContext?.to ?? entry.origin?.to ?? targetTo,
        text,
        mediaUrls: [],
        accountId:
          entry.lastAccountId ?? entry.deliveryContext?.accountId ?? entry.origin?.accountId,
        sessionKey,
        agentId,
        isGroup: entry.chatType === "group",
        groupId: entry.groupId,
        source: "session",
        sourceRef: sessionFile,
      });
    }
  }

  return filterBackfilledEntries(entries, opts);
}

export async function queryBackfilledOutboundEntries(
  opts: OutboundHistoryBackfillOptions,
): Promise<OutboundHistoryQueryEntry[]> {
  const [cronEntries, sessionEntries] = await Promise.all([
    readCronBackfillEntries(opts),
    readSessionBackfillEntries(opts),
  ]);
  const deduped = new Map<string, OutboundHistoryQueryEntry>();
  for (const entry of [...cronEntries, ...sessionEntries]) {
    const key = `${entry.timestamp}\u0000${entry.channel}\u0000${entry.to}\u0000${entry.text}`;
    if (!deduped.has(key)) {
      deduped.set(key, entry);
    }
  }
  return Array.from(deduped.values()).toSorted(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  );
}
