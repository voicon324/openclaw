import { resolveOutboundHistoryLogPath } from "../../infra/outbound/history-log.js";
import {
  normalizeOutboundHistoryChannel,
  normalizeOutboundHistoryEvent,
  parsePositiveLimit,
  queryOutboundHistoryEntries,
  resolveOutboundHistorySince,
} from "../../infra/outbound/history-query.js";
import { formatLocalIsoWithOffset } from "../../logging/timestamps.js";
import { defaultRuntime, type RuntimeEnv } from "../../runtime.js";
import { theme } from "../../terminal/theme.js";

export type ChannelsHistoryOptions = {
  channel?: string;
  to?: string;
  event?: string;
  since?: string;
  morning?: boolean;
  contains?: string;
  limit?: string | number;
  json?: boolean;
};

const DEFAULT_LIMIT = 200;

function previewText(value: string, maxChars = 160): string {
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) {
    return "(no text)";
  }
  if (compact.length <= maxChars) {
    return compact;
  }
  return `${compact.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

function formatHistoryTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return formatLocalIsoWithOffset(parsed);
}

export async function channelsHistoryCommand(
  opts: ChannelsHistoryOptions,
  runtime: RuntimeEnv = defaultRuntime,
) {
  const limit = parsePositiveLimit(opts.limit, DEFAULT_LIMIT);
  const event = normalizeOutboundHistoryEvent(opts.event);
  const since = resolveOutboundHistorySince({
    since: opts.since,
    morning: opts.morning,
    now: new Date(),
  });
  if (since === null) {
    runtime.error(`Invalid --since value: ${String(opts.since ?? "")}`);
    runtime.exit(1);
    return;
  }

  const to = opts.to?.trim();
  const contains = opts.contains?.trim().toLowerCase();
  const file = resolveOutboundHistoryLogPath();
  const channel = normalizeOutboundHistoryChannel(opts.channel);
  const entries = await queryOutboundHistoryEntries({
    filePath: file,
    channel,
    to,
    contains,
    event: event === "all" ? undefined : event,
    since,
    limit,
  });

  if (opts.json) {
    runtime.log(
      JSON.stringify(
        {
          file,
          count: entries.length,
          filters: {
            channel: channel || null,
            to: to || null,
            event,
            since: since?.toISOString() ?? null,
            contains: contains || null,
            limit,
          },
          entries,
        },
        null,
        2,
      ),
    );
    return;
  }

  runtime.log(theme.info(`History file: ${file}`));
  if (since) {
    runtime.log(theme.info(`Since: ${formatHistoryTimestamp(since.toISOString())}`));
  }
  if (entries.length === 0) {
    runtime.log(theme.muted("No matching outbound history."));
    return;
  }

  for (const entry of entries) {
    const suffix: string[] = [];
    if (entry.mediaUrls.length > 0) {
      suffix.push(`media=${entry.mediaUrls.length}`);
    }
    if (entry.accountId) {
      suffix.push(`account=${entry.accountId}`);
    }
    if (entry.error) {
      suffix.push(`error=${entry.error}`);
    }
    const meta = suffix.length > 0 ? ` (${suffix.join(", ")})` : "";
    runtime.log(
      `${formatHistoryTimestamp(entry.timestamp)} [${entry.event}] ${entry.channel} -> ${entry.to}: ${previewText(entry.text)}${meta}`,
    );
  }
}
