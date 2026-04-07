import { normalizeAgentId, parseAgentSessionKey } from "../../routing/session-key.js";
import {
  matchesHistoryTarget,
  queryBackfilledOutboundEntries,
  type OutboundHistoryQueryEntry,
} from "./history-backfill.js";
import type { OutboundHistoryEvent } from "./history-log.js";
import { readOutboundHistoryEntries } from "./history-log.js";

const MORNING_HOUR = 6;

export type OutboundHistoryQueryOptions = {
  filePath?: string;
  channel?: string;
  to?: string;
  event?: OutboundHistoryEvent;
  since?: Date | string | number;
  contains?: string;
  limit?: number;
  agentId?: string;
};

function resolveEntryAgentId(entry: { agentId?: string; sessionKey?: string }): string | undefined {
  const explicitAgentId = entry.agentId?.trim();
  if (explicitAgentId) {
    return normalizeAgentId(explicitAgentId);
  }
  const parsed = entry.sessionKey ? parseAgentSessionKey(entry.sessionKey) : null;
  return parsed?.agentId ? normalizeAgentId(parsed.agentId) : undefined;
}

export function parsePositiveLimit(value: string | number | undefined, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallback;
}

export function normalizeOutboundHistoryEvent(
  raw?: string,
  defaultValue: "sent" | "failed" | "all" = "sent",
): "sent" | "failed" | "all" {
  const value = raw?.trim().toLowerCase();
  if (value === "failed") {
    return "failed";
  }
  if (value === "all") {
    return "all";
  }
  if (value === "sent") {
    return "sent";
  }
  return defaultValue;
}

export function normalizeOutboundHistoryChannel(raw?: string): string | undefined {
  const value = raw?.trim().toLowerCase();
  if (!value || value === "all") {
    return undefined;
  }
  return value;
}

function parseLocalTimeSince(raw: string, now: Date): Date | null {
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return null;
  }
  const hour = Number.parseInt(match[1] ?? "", 10);
  const minute = Number.parseInt(match[2] ?? "", 10);
  if (
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const parsed = new Date(now);
  parsed.setHours(hour, minute, 0, 0);
  return parsed;
}

export function resolveOutboundHistorySince(params: {
  since?: string;
  morning?: boolean;
  now?: Date;
}): Date | undefined | null {
  const now = params.now ?? new Date();
  const rawSince = params.since?.trim();
  if (rawSince) {
    const localTime = parseLocalTimeSince(rawSince, now);
    if (localTime) {
      return localTime;
    }
    const parsed = new Date(rawSince);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (!params.morning) {
    return undefined;
  }
  const morning = new Date(now);
  morning.setHours(MORNING_HOUR, 0, 0, 0);
  return morning;
}

export async function queryOutboundHistoryEntries(
  opts: OutboundHistoryQueryOptions = {},
): Promise<OutboundHistoryQueryEntry[]> {
  const to = opts.to?.trim();
  const contains = opts.contains?.trim().toLowerCase();
  const targetAgentId = opts.agentId?.trim() ? normalizeAgentId(opts.agentId) : undefined;
  let entries = await readOutboundHistoryEntries({
    filePath: opts.filePath,
    channel: opts.channel,
    event: opts.event,
    since: opts.since,
  });

  if (targetAgentId) {
    entries = entries.filter((entry) => resolveEntryAgentId(entry) === targetAgentId);
  }
  if (to) {
    entries = entries.filter((entry) => matchesHistoryTarget(entry.to, to, entry.channel));
  }
  if (contains) {
    entries = entries.filter((entry) => entry.text.toLowerCase().includes(contains));
  }
  const loggedEntries = entries.map((entry) => ({ ...entry, source: "log" as const }));
  const earliestLoggedTimestampMs =
    loggedEntries.length > 0
      ? Math.min(
          ...loggedEntries.map((entry) => Date.parse(entry.timestamp)).filter(Number.isFinite),
        )
      : null;

  const backfilledEntries = await queryBackfilledOutboundEntries({
    channel: opts.channel,
    to,
    event: opts.event,
    since: opts.since,
    contains,
    limit: opts.limit,
    before: earliestLoggedTimestampMs === null ? undefined : earliestLoggedTimestampMs,
    agentId: targetAgentId,
  });

  const combined = [...backfilledEntries, ...loggedEntries].toSorted(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  );
  if (
    typeof opts.limit === "number" &&
    Number.isFinite(opts.limit) &&
    opts.limit > 0 &&
    combined.length > opts.limit
  ) {
    return combined.slice(combined.length - Math.floor(opts.limit));
  }
  return combined;
}
