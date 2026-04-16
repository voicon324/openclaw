import "./isolated-agent.mocks.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runSubagentAnnounceFlow } from "../agents/subagent-announce.js";
import { createThreadDiscord } from "../discord/send.messages.js";
import { readOutboundHistoryEntries } from "../infra/outbound/history-log.js";
import {
  createCliDeps,
  expectDirectTelegramDelivery,
  mockAgentPayloads,
  runTelegramAnnounceTurn,
} from "./isolated-agent.delivery.test-helpers.js";
import { runCronIsolatedAgentTurn } from "./isolated-agent.js";
import {
  makeCfg,
  makeJob,
  withTempCronHome,
  writeSessionStore,
  writeSessionStoreEntries,
} from "./isolated-agent.test-harness.js";
import { setupIsolatedAgentTurnMocks } from "./isolated-agent.test-setup.js";

describe("runCronIsolatedAgentTurn forum topic delivery", () => {
  beforeEach(() => {
    setupIsolatedAgentTurnMocks();
  });

  it("routes forum-topic and plain telegram targets through the correct delivery path", async () => {
    await withTempCronHome(async (home) => {
      const storePath = await writeSessionStore(home, { lastProvider: "webchat", lastTo: "" });
      const deps = createCliDeps();
      mockAgentPayloads([{ text: "forum message" }]);

      const res = await runTelegramAnnounceTurn({
        home,
        storePath,
        deps,
        delivery: { mode: "announce", channel: "telegram", to: "123:topic:42" },
      });

      expect(res.status).toBe("ok");
      expect(res.delivered).toBe(true);
      expect(runSubagentAnnounceFlow).not.toHaveBeenCalled();
      expectDirectTelegramDelivery(deps, {
        chatId: "123",
        text: "forum message",
        messageThreadId: 42,
      });

      vi.clearAllMocks();
      mockAgentPayloads([{ text: "plain message" }]);

      const plainRes = await runTelegramAnnounceTurn({
        home,
        storePath,
        deps,
        delivery: { mode: "announce", channel: "telegram", to: "123" },
      });

      expect(plainRes.status).toBe("ok");
      expect(runSubagentAnnounceFlow).toHaveBeenCalledTimes(1);
      const announceArgs = vi.mocked(runSubagentAnnounceFlow).mock.calls[0]?.[0] as
        | { expectsCompletionMessage?: boolean }
        | undefined;
      expect(announceArgs?.expectsCompletionMessage).toBe(true);
      expect(deps.sendMessageTelegram).not.toHaveBeenCalled();
    });
  });

  it("sends Discord report text in-channel and chart media inside a thread when mediaThread is enabled", async () => {
    await withTempCronHome(async (home) => {
      const storePath = await writeSessionStore(home, { lastProvider: "webchat", lastTo: "" });
      const sendMessageDiscord = vi
        .fn()
        .mockResolvedValueOnce({ messageId: "msg-main", channelId: "parent-channel" })
        .mockResolvedValueOnce({ messageId: "msg-chart-1", channelId: "thread-created" })
        .mockResolvedValueOnce({ messageId: "msg-chart-2", channelId: "thread-created" });
      const deps = createCliDeps({ sendMessageDiscord });
      mockAgentPayloads([
        {
          text: "⚡ DNSE sector breakout cuối phiên\n\nMEDIA:https://x.test/chart-a.png\nMEDIA:https://x.test/chart-b.png",
        },
      ]);
      vi.mocked(createThreadDiscord).mockClear();

      const res = await runCronIsolatedAgentTurn({
        cfg: makeCfg(home, storePath, {
          channels: { discord: { token: "discord-token" } },
        }),
        deps,
        job: {
          ...makeJob({ kind: "agentTurn", message: "do it" }),
          name: "DNSE Sector Breakout Close",
          delivery: {
            mode: "announce",
            channel: "discord",
            to: "channel:parent-channel",
            mediaThread: true,
            mediaThreadName: "DNSE charts",
            mediaThreadAutoArchiveMin: 1440,
          },
        },
        message: "do it",
        sessionKey: "cron:job-1",
        lane: "cron",
      });

      expect(res.status).toBe("ok");
      expect(res.delivered).toBe(true);
      expect(runSubagentAnnounceFlow).not.toHaveBeenCalled();
      expect(createThreadDiscord).toHaveBeenCalledWith(
        "parent-channel",
        {
          name: "DNSE charts",
          messageId: "msg-main",
          autoArchiveMinutes: 1440,
        },
        { accountId: undefined },
      );
      expect(sendMessageDiscord).toHaveBeenCalledTimes(3);
      expect(sendMessageDiscord).toHaveBeenNthCalledWith(
        1,
        "channel:parent-channel",
        "⚡ DNSE sector breakout cuối phiên",
        expect.objectContaining({ verbose: false }),
      );
      expect(sendMessageDiscord).toHaveBeenNthCalledWith(
        2,
        "channel:thread-created",
        "",
        expect.objectContaining({ mediaUrl: "https://x.test/chart-a.png" }),
      );
      expect(sendMessageDiscord).toHaveBeenNthCalledWith(
        3,
        "channel:thread-created",
        "",
        expect.objectContaining({ mediaUrl: "https://x.test/chart-b.png" }),
      );
      const history = await readOutboundHistoryEntries({ channel: "discord" });
      const mediaEntry = history.find((entry) => entry.mediaUrls.length === 2);
      expect(mediaEntry).toMatchObject({
        to: "channel:thread-created",
        mediaUrls: ["https://x.test/chart-a.png", "https://x.test/chart-b.png"],
      });
      expect(mediaEntry?.threadId).toBeUndefined();
    });
  });

  it("uses a fresh Discord media thread even when the delivery route has an inherited thread", async () => {
    await withTempCronHome(async (home) => {
      const storePath = await writeSessionStoreEntries(home, {
        "agent:main:main": {
          sessionId: "main-session",
          updatedAt: Date.now(),
          lastProvider: "discord",
          lastChannel: "discord",
          lastTo: "channel:parent-channel",
          lastThreadId: "old-thread",
        },
      });
      const sendMessageDiscord = vi
        .fn()
        .mockResolvedValueOnce({ messageId: "msg-main", channelId: "parent-channel" })
        .mockResolvedValueOnce({ messageId: "msg-chart", channelId: "thread-created" });
      const deps = createCliDeps({ sendMessageDiscord });
      mockAgentPayloads([
        {
          text: "⚡ DNSE sector breakout cuối phiên\n\nMEDIA:https://x.test/chart-a.png",
        },
      ]);
      vi.mocked(createThreadDiscord).mockClear();

      const res = await runCronIsolatedAgentTurn({
        cfg: makeCfg(home, storePath, {
          channels: { discord: { token: "discord-token" } },
        }),
        deps,
        job: {
          ...makeJob({ kind: "agentTurn", message: "do it" }),
          name: "DNSE Sector Breakout Close",
          delivery: {
            mode: "announce",
            channel: "discord",
            to: "channel:parent-channel",
            mediaThread: true,
            mediaThreadName: "DNSE charts",
          },
        },
        message: "do it",
        sessionKey: "cron:job-1",
        lane: "cron",
      });

      expect(res.status).toBe("ok");
      expect(res.delivered).toBe(true);
      expect(runSubagentAnnounceFlow).not.toHaveBeenCalled();
      expect(createThreadDiscord).toHaveBeenCalledWith(
        "parent-channel",
        {
          name: "DNSE charts",
          messageId: "msg-main",
        },
        { accountId: undefined },
      );
      expect(sendMessageDiscord).toHaveBeenNthCalledWith(
        1,
        "channel:parent-channel",
        "⚡ DNSE sector breakout cuối phiên",
        expect.objectContaining({ verbose: false }),
      );
      expect(sendMessageDiscord).toHaveBeenNthCalledWith(
        2,
        "channel:thread-created",
        "",
        expect.objectContaining({ mediaUrl: "https://x.test/chart-a.png" }),
      );
    });
  });
});
