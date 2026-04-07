import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withEnvAsync } from "../../test-utils/env.js";
import { appendOutboundHistoryEntry, resolveOutboundHistoryLogPath } from "./history-log.js";
import { queryOutboundHistoryEntries } from "./history-query.js";

describe("queryOutboundHistoryEntries", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("merges log entries with cron and session backfill before the first persisted log entry", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-history-query-"));
    await withEnvAsync(
      {
        OPENCLAW_STATE_DIR: tmpRoot,
        TZ: "Asia/Ho_Chi_Minh",
      },
      async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-04-01T07:30:00.000Z"));

        const logPath = resolveOutboundHistoryLogPath();
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-04-01T06:45:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "telegram:-1001",
            text: "Post-deploy outbound log",
            mediaUrls: [],
            agentId: "quant",
          },
          { filePath: logPath },
        );
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-04-01T06:50:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "telegram:-1001",
            text: "Other agent outbound log",
            mediaUrls: [],
            agentId: "discord_news",
          },
          { filePath: logPath },
        );

        const cronDir = path.join(tmpRoot, "cron");
        await fs.mkdir(path.join(cronDir, "runs"), { recursive: true });
        await fs.writeFile(
          path.join(cronDir, "jobs.json"),
          JSON.stringify(
            {
              version: 1,
              jobs: [
                {
                  id: "job-1",
                  agentId: "quant",
                  name: "Morning digest",
                  enabled: true,
                  createdAtMs: 0,
                  updatedAtMs: 0,
                  schedule: { kind: "cron", expr: "15 8 * * 1-5", tz: "Asia/Ho_Chi_Minh" },
                  sessionTarget: "isolated",
                  wakeMode: "now",
                  payload: { kind: "agentTurn", message: "digest" },
                  delivery: { mode: "announce", channel: "telegram", to: "-1001" },
                  state: {},
                },
              ],
            },
            null,
            2,
          ),
          "utf-8",
        );
        await fs.writeFile(
          path.join(cronDir, "runs", "job-1.jsonl"),
          `${JSON.stringify({
            ts: Date.parse("2026-04-01T04:30:00.000Z"),
            jobId: "job-1",
            action: "finished",
            status: "ok",
            summary: "Morning cron alert",
            delivered: true,
            deliveryStatus: "delivered",
            sessionKey: "agent:quant:cron:job-1:run:abc",
          })}\n`,
          "utf-8",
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
                lastAccountId: "default",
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
              timestamp: "2026-04-01T03:40:00.000Z",
              cwd: "/tmp",
            }),
            JSON.stringify({
              type: "message",
              timestamp: "2026-04-01T04:00:00.000Z",
              message: {
                role: "assistant",
                content: [{ type: "text", text: "Transcript backfill reply" }],
              },
            }),
          ].join("\n"),
          "utf-8",
        );

        const entries = await queryOutboundHistoryEntries({
          filePath: logPath,
          channel: "telegram",
          to: "telegram:-1001",
          since: new Date("2026-03-31T23:00:00.000Z"),
          agentId: "quant",
        });

        expect(entries.map((entry) => ({ text: entry.text, source: entry.source }))).toEqual([
          { text: "Transcript backfill reply", source: "session" },
          { text: "Morning cron alert", source: "cron" },
          { text: "Post-deploy outbound log", source: "log" },
        ]);
      },
    );
  });
});
