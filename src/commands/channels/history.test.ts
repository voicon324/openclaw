import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendOutboundHistoryEntry,
  resolveOutboundHistoryLogPath,
} from "../../infra/outbound/history-log.js";
import type { RuntimeEnv } from "../../runtime.js";
import { withEnvAsync } from "../../test-utils/env.js";
import { channelsHistoryCommand } from "./history.js";

function createRuntimeMock() {
  return {
    log: vi.fn<(message: string) => void>(),
    error: vi.fn<(message: string) => void>(),
    exit: vi.fn<(code: number) => void>(),
  } as unknown as RuntimeEnv & {
    log: ReturnType<typeof vi.fn<(message: string) => void>>;
    error: ReturnType<typeof vi.fn<(message: string) => void>>;
    exit: ReturnType<typeof vi.fn<(code: number) => void>>;
  };
}

describe("channelsHistoryCommand", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("filters outbound history from this morning in JSON mode", async () => {
    const runtime = createRuntimeMock();
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-channels-history-"));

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
            timestamp: "2026-03-31T22:50:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "-100123",
            text: "Before morning",
            mediaUrls: [],
          },
          { filePath: logPath },
        );
        await appendOutboundHistoryEntry(
          {
            timestamp: "2026-03-31T23:30:00.000Z",
            event: "sent",
            channel: "telegram",
            to: "-100123",
            text: "Morning digest",
            mediaUrls: [],
          },
          { filePath: logPath },
        );

        await channelsHistoryCommand(
          {
            channel: "telegram",
            to: "-100123",
            morning: true,
            json: true,
          },
          runtime,
        );

        expect(runtime.error).not.toHaveBeenCalled();
        expect(runtime.exit).not.toHaveBeenCalled();
        expect(runtime.log).toHaveBeenCalledTimes(1);
        const payload = JSON.parse(runtime.log.mock.calls[0]?.[0] ?? "{}") as {
          count: number;
          entries: Array<{ text: string }>;
        };
        expect(payload.count).toBe(1);
        expect(payload.entries.map((entry) => entry.text)).toEqual(["Morning digest"]);
      },
    );
  });

  it("prints matching failed entries in text mode and truncates previews", async () => {
    const runtime = createRuntimeMock();
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-channels-history-"));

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
            to: "-100999",
            text:
              "Market alert failed because downstream send rejected the payload after formatting " +
              "x".repeat(180),
            mediaUrls: ["https://example.com/chart.png"],
            error: "network down",
            accountId: "alerts",
          },
          { filePath: logPath },
        );

        await channelsHistoryCommand(
          {
            event: "failed",
            contains: "market alert",
          },
          runtime,
        );

        const lines = runtime.log.mock.calls.map(([line]) => String(line));
        expect(lines[0]).toContain("outbound-messages.jsonl");
        expect(lines[1]).toContain("[failed] telegram -> -100999");
        expect(lines[1]).toContain("media=1");
        expect(lines[1]).toContain("account=alerts");
        expect(lines[1]).toContain("error=network down");
        expect(lines[1]).toContain("Market alert failed");
        expect(lines[1]).toContain("…");
      },
    );
  });

  it("rejects invalid since values", async () => {
    const runtime = createRuntimeMock();

    await channelsHistoryCommand(
      {
        since: "not-a-time",
      },
      runtime,
    );

    expect(runtime.error).toHaveBeenCalledWith("Invalid --since value: not-a-time");
    expect(runtime.exit).toHaveBeenCalledWith(1);
  });
});
