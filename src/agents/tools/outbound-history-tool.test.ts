import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendOutboundHistoryEntry,
  resolveOutboundHistoryLogPath,
} from "../../infra/outbound/history-log.js";
import { withEnvAsync } from "../../test-utils/env.js";
import { createOutboundHistoryTool } from "./outbound-history-tool.js";

describe("outbound_history tool", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses current target in auto scope and falls back to current channel when needed", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-outbound-history-tool-"));
    await withEnvAsync(
      {
        OPENCLAW_STATE_DIR: tmpRoot,
        TZ: "Asia/Ho_Chi_Minh",
      },
      async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-04-01T05:30:00.000Z"));

        const logPath = resolveOutboundHistoryLogPath();
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-03-31T23:10:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "telegram:group:-1001",
            text: "Current room digest",
            mediaUrls: [],
            agentId: "quant",
          },
          { filePath: logPath },
        );
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-03-31T23:20:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "telegram:group:-1002",
            text: "Other room digest",
            mediaUrls: [],
            agentId: "quant",
          },
          { filePath: logPath },
        );

        const tool = createOutboundHistoryTool({
          agentChannel: "telegram",
          agentTo: "telegram:group:-1001",
          agentSessionKey: "agent:quant:telegram:group:-1001",
        });
        const result = await tool.execute("call-1", { morning: true });
        const details = result.details as {
          count?: number;
          filters?: { appliedScope?: string };
          entries?: Array<{ text?: string }>;
        };
        expect(details.count).toBe(1);
        expect(details.filters?.appliedScope).toBe("current-target");
        expect(details.entries?.map((entry) => entry.text)).toEqual(["Current room digest"]);

        const fallbackTool = createOutboundHistoryTool({
          agentChannel: "telegram",
          agentTo: "telegram:group:-9999",
          agentSessionKey: "agent:quant:telegram:group:-9999",
        });
        const fallbackResult = await fallbackTool.execute("call-2", { morning: true });
        const fallbackDetails = fallbackResult.details as {
          count?: number;
          filters?: { appliedScope?: string };
          entries?: Array<{ text?: string }>;
        };
        expect(fallbackDetails.count).toBe(2);
        expect(fallbackDetails.filters?.appliedScope).toBe("current-channel-fallback");
        expect(fallbackDetails.entries?.map((entry) => entry.text)).toEqual([
          "Current room digest",
          "Other room digest",
        ]);
      },
    );
  });

  it("falls back to channel-wide deliveries when the current target only has transcript replies", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-outbound-history-tool-"));
    await withEnvAsync(
      {
        OPENCLAW_STATE_DIR: tmpRoot,
        TZ: "Asia/Ho_Chi_Minh",
      },
      async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-04-01T05:30:00.000Z"));

        const logPath = resolveOutboundHistoryLogPath();
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-03-31T23:20:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "telegram:group:-1002",
            text: "Morning digest from delivery log",
            mediaUrls: [],
            agentId: "quant",
          },
          { filePath: logPath },
        );
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-03-31T23:25:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "telegram:group:-1001",
            text: "Other agent noise",
            mediaUrls: [],
            agentId: "discord_news",
          },
          { filePath: logPath },
        );

        const sessionsDir = path.join(tmpRoot, "agents", "quant", "sessions");
        await fs.mkdir(sessionsDir, { recursive: true });
        const sessionFile = path.join(sessionsDir, "session-1.jsonl");
        await fs.writeFile(
          path.join(sessionsDir, "sessions.json"),
          JSON.stringify(
            {
              "agent:quant:telegram:group:-1001": {
                sessionId: "session-1",
                updatedAt: Date.now(),
                sessionFile,
                channel: "telegram",
                chatType: "group",
                groupId: "-1001",
                lastTo: "telegram:-1001",
                origin: {
                  provider: "telegram",
                  to: "telegram:-1001",
                },
              },
            },
            null,
            2,
          ),
          "utf-8",
        );
        await fs.writeFile(
          sessionFile,
          [
            JSON.stringify({
              type: "session",
              version: 3,
              id: "session-1",
              timestamp: "2026-03-31T23:00:00.000Z",
              cwd: "/tmp",
            }),
            JSON.stringify({
              type: "message",
              timestamp: "2026-03-31T23:10:00.000Z",
              message: {
                role: "assistant",
                content: [{ type: "text", text: "Please forward the alerts here first." }],
              },
            }),
          ].join("\n"),
          "utf-8",
        );

        const tool = createOutboundHistoryTool({
          agentChannel: "telegram",
          agentTo: "telegram:group:-1001",
          agentSessionKey: "agent:quant:telegram:group:-1001",
        });
        const result = await tool.execute("call-4", { morning: true });
        const details = result.details as {
          count?: number;
          filters?: { appliedScope?: string };
          entries?: Array<{ text?: string }>;
        };

        expect(details.count).toBe(1);
        expect(details.filters?.appliedScope).toBe("current-channel-fallback");
        expect(details.entries?.map((entry) => entry.text)).toEqual([
          "Morning digest from delivery log",
        ]);
      },
    );
  });

  it("truncates long text and supports explicit filters", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-outbound-history-tool-"));
    await withEnvAsync(
      {
        OPENCLAW_STATE_DIR: tmpRoot,
      },
      async () => {
        const logPath = resolveOutboundHistoryLogPath();
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-04-01T04:10:00.000Z",
            event: "failed",
            channel: "telegram",
            to: "-100123",
            text: `ALERT ${"x".repeat(1200)}`,
            mediaUrls: [],
            error: `network ${"y".repeat(400)}`,
          },
          { filePath: logPath },
        );

        const tool = createOutboundHistoryTool();
        const result = await tool.execute("call-3", {
          channel: "telegram",
          event: "failed",
          contains: "alert",
          scope: "all",
        });
        const details = result.details as {
          count?: number;
          entries?: Array<{ text?: string; error?: string; mediaCount?: number }>;
        };
        expect(details.count).toBe(1);
        expect(details.entries?.[0]?.text?.endsWith("…")).toBe(true);
        expect(details.entries?.[0]?.error?.endsWith("…")).toBe(true);
        expect(details.entries?.[0]?.mediaCount).toBe(0);
      },
    );
  });
});
