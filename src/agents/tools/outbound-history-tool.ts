import { Type } from "@sinclair/typebox";
import { resolveOutboundHistoryLogPath } from "../../infra/outbound/history-log.js";
import {
  normalizeOutboundHistoryChannel,
  normalizeOutboundHistoryEvent,
  parsePositiveLimit,
  queryOutboundHistoryEntries,
  resolveOutboundHistorySince,
} from "../../infra/outbound/history-query.js";
import { resolveAgentIdFromSessionKey } from "../../routing/session-key.js";
import { truncateUtf16Safe } from "../../utils.js";
import type { GatewayMessageChannel } from "../../utils/message-channel.js";
import type { AnyAgentTool } from "./common.js";
import { jsonResult, readStringParam, ToolInputError } from "./common.js";

const OutboundHistoryToolSchema = Type.Object({
  channel: Type.Optional(Type.String()),
  to: Type.Optional(Type.String()),
  event: Type.Optional(Type.String()),
  since: Type.Optional(Type.String()),
  morning: Type.Optional(Type.Boolean()),
  contains: Type.Optional(Type.String()),
  limit: Type.Optional(Type.Number({ minimum: 1 })),
  scope: Type.Optional(Type.String()),
});

const DEFAULT_LIMIT = 50;
const TEXT_MAX_CHARS = 800;
const ERROR_MAX_CHARS = 300;

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }
  return `${truncateUtf16Safe(value, maxChars).trimEnd()}…`;
}

function normalizeScope(raw?: string): "auto" | "current" | "channel" | "all" {
  const value = raw?.trim().toLowerCase();
  if (value === "current") {
    return "current";
  }
  if (value === "channel") {
    return "channel";
  }
  if (value === "all") {
    return "all";
  }
  return "auto";
}

function hasNonSessionEntries(entries: Array<{ source?: string }>): boolean {
  return entries.some((entry) => entry.source === "log" || entry.source === "cron");
}

export function createOutboundHistoryTool(opts?: {
  agentChannel?: GatewayMessageChannel;
  agentTo?: string;
  agentSessionKey?: string;
}): AnyAgentTool {
  return {
    label: "Outbound History",
    name: "outbound_history",
    description:
      'Inspect messages this bot previously sent. Use when the user asks what you already posted/notified/sent earlier, especially requests like "from this morning" or "what did you alert before?". Defaults to the current channel; `scope="auto"` tries the current target first, then falls back to the current channel.',
    parameters: OutboundHistoryToolSchema,
    execute: async (_toolCallId, args) => {
      const params = args as Record<string, unknown>;
      const scope = normalizeScope(readStringParam(params, "scope"));
      const defaultChannel = normalizeOutboundHistoryChannel(opts?.agentChannel);
      const explicitChannel = normalizeOutboundHistoryChannel(readStringParam(params, "channel"));
      const defaultTo = opts?.agentTo?.trim() || undefined;
      const explicitTo = readStringParam(params, "to");
      const event = normalizeOutboundHistoryEvent(readStringParam(params, "event"));
      const agentId = opts?.agentSessionKey?.trim()
        ? resolveAgentIdFromSessionKey(opts.agentSessionKey)
        : undefined;
      const since = resolveOutboundHistorySince({
        since: readStringParam(params, "since"),
        morning: params.morning === true,
        now: new Date(),
      });
      if (since === null) {
        throw new ToolInputError("since must be an ISO timestamp or local HH:MM");
      }
      const limit = parsePositiveLimit(
        typeof params.limit === "number" ? params.limit : undefined,
        DEFAULT_LIMIT,
      );
      const contains = readStringParam(params, "contains");
      const file = resolveOutboundHistoryLogPath();

      const baseQuery = {
        filePath: file,
        channel: scope === "all" ? undefined : (explicitChannel ?? defaultChannel),
        event: event === "all" ? undefined : event,
        since,
        contains,
        limit,
        agentId,
      };

      let entries = await queryOutboundHistoryEntries({
        ...baseQuery,
        to: explicitTo,
      });
      let appliedScope: string =
        scope === "all"
          ? "all"
          : explicitTo
            ? "explicit-target"
            : explicitChannel
              ? "explicit-channel"
              : defaultChannel
                ? "current-channel"
                : "all";

      if (!explicitTo && defaultTo && (scope === "auto" || scope === "current")) {
        const targetEntries = await queryOutboundHistoryEntries({
          ...baseQuery,
          to: defaultTo,
        });
        if (scope === "current") {
          entries = targetEntries;
          appliedScope = "current-target";
        } else if (targetEntries.length === 0) {
          if (defaultChannel) {
            appliedScope = "current-channel-fallback";
          }
        } else if (hasNonSessionEntries(targetEntries) || !hasNonSessionEntries(entries)) {
          entries = targetEntries;
          appliedScope = "current-target";
        } else if (defaultChannel) {
          appliedScope = "current-channel-fallback";
        }
      }

      return jsonResult({
        file,
        count: entries.length,
        defaults: {
          channel: defaultChannel ?? null,
          to: defaultTo ?? null,
        },
        filters: {
          scope,
          appliedScope,
          channel: baseQuery.channel ?? null,
          to: explicitTo ?? (appliedScope === "current-target" ? (defaultTo ?? null) : null),
          event,
          since: since?.toISOString() ?? null,
          contains: contains ?? null,
          limit,
        },
        entries: entries.map((entry) => ({
          ...entry,
          text: truncateText(entry.text, TEXT_MAX_CHARS),
          error: entry.error ? truncateText(entry.error, ERROR_MAX_CHARS) : undefined,
          mediaCount: entry.mediaUrls.length,
        })),
      });
    },
  };
}
