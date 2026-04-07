import type { OpenClawConfig, PluginRuntime } from "openclaw/plugin-sdk/discord";
import { describe, expect, it, vi } from "vitest";
import { discordPlugin } from "./channel.js";
import { setDiscordRuntime } from "./runtime.js";

describe("discordPlugin outbound", () => {
  it("forwards mediaLocalRoots to sendMessageDiscord", async () => {
    const sendMessageDiscord = vi.fn(async () => ({ messageId: "m1" }));
    setDiscordRuntime({
      channel: {
        discord: {
          sendMessageDiscord,
        },
      },
    } as unknown as PluginRuntime);

    const result = await discordPlugin.outbound!.sendMedia!({
      cfg: {} as OpenClawConfig,
      to: "channel:123",
      text: "hi",
      mediaUrl: "/tmp/image.png",
      mediaLocalRoots: ["/tmp/agent-root"],
      accountId: "work",
    });

    expect(sendMessageDiscord).toHaveBeenCalledWith(
      "channel:123",
      "hi",
      expect.objectContaining({
        mediaUrl: "/tmp/image.png",
        mediaLocalRoots: ["/tmp/agent-root"],
      }),
    );
    expect(result).toMatchObject({ channel: "discord", messageId: "m1" });
  });

  it("compacts structured alert section spacing before sending", async () => {
    const sendMessageDiscord = vi.fn(async () => ({ messageId: "m2" }));
    setDiscordRuntime({
      channel: {
        discord: {
          sendMessageDiscord,
        },
      },
    } as unknown as PluginRuntime);

    await discordPlugin.outbound!.sendText!({
      cfg: {} as OpenClawConfig,
      to: "channel:123",
      text: "🛰️ Nguồn: CafeF\n\n🏷️ Nhóm: 🏛️ Chính sách\n\n🚨 Tin chính\nKiểm tra doanh nghiệp xăng dầu.",
    });

    expect(sendMessageDiscord).toHaveBeenCalledWith(
      "channel:123",
      "🛰️ Nguồn: CafeF\n🏷️ Nhóm: 🏛️ Chính sách\n🚨 Tin chính\nKiểm tra doanh nghiệp xăng dầu.",
      expect.objectContaining({
        verbose: false,
      }),
    );
  });
});
