import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { withEnvAsync } from "../../test-utils/env.js";
import {
  readOutboundHistoryEntries,
  recordOutboundHistory,
  resolveOutboundHistoryLogPath,
} from "./history-log.js";

describe("outbound history log", () => {
  it("persists and reads outbound history entries from the state log", async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-history-log-"));
    await withEnvAsync(
      {
        OPENCLAW_STATE_DIR: tmpRoot,
      },
      async () => {
        await recordOutboundHistory({
          channel: "telegram",
          accountId: "alerts",
          to: "-100123",
          threadId: "42",
          text: "Morning digest",
          mediaUrls: ["https://example.com/chart.png"],
          success: true,
          messageId: "42",
          sessionKey: "agent:main:telegram",
          agentId: "main",
          isGroup: true,
          groupId: "telegram:group:-100123",
        });

        const logPath = resolveOutboundHistoryLogPath();
        const raw = await fs.readFile(logPath, "utf-8");
        expect(raw).toContain("Morning digest");

        const entries = await readOutboundHistoryEntries({
          channel: "telegram",
          event: "sent",
          filePath: logPath,
        });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
          channel: "telegram",
          accountId: "alerts",
          to: "-100123",
          threadId: "42",
          text: "Morning digest",
          mediaUrls: ["https://example.com/chart.png"],
          event: "sent",
          messageId: "42",
          sessionKey: "agent:main:telegram",
          agentId: "main",
          isGroup: true,
          groupId: "telegram:group:-100123",
        });
      },
    );
  });
});
