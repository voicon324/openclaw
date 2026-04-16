import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENAI_CODEX_DEFAULT_MODEL } from "./openai-codex-model-default.js";

const loadValidConfigOrThrow = vi.fn();
const updateConfig = vi.fn();
const resolveDefaultAgentId = vi.fn();
const resolveAgentDir = vi.fn();
const resolveAgentWorkspaceDir = vi.fn();
const resolveDefaultAgentWorkspaceDir = vi.fn();
const upsertAuthProfile = vi.fn();
const logConfigUpdated = vi.fn();
const resolvePluginProviders = vi.fn();
const createClackPrompter = vi.fn();
const isRemoteEnvironment = vi.fn();
const openUrl = vi.fn();
const loginOpenAICodexOAuth = vi.fn();

vi.mock("../agents/agent-scope.js", () => ({
  resolveAgentDir,
  resolveAgentWorkspaceDir,
  resolveDefaultAgentId,
}));

vi.mock("../agents/auth-profiles.js", () => ({
  upsertAuthProfile,
}));

vi.mock("../agents/workspace.js", () => ({
  resolveDefaultAgentWorkspaceDir,
}));

vi.mock("../config/logging.js", () => ({
  logConfigUpdated,
}));

vi.mock("../plugins/providers.js", () => ({
  resolvePluginProviders,
}));

vi.mock("../wizard/clack-prompter.js", () => ({
  createClackPrompter,
}));

vi.mock("./oauth-env.js", () => ({
  isRemoteEnvironment,
}));

vi.mock("./onboard-auth.js", () => ({
  applyAuthProfileConfig: (
    cfg: Record<string, unknown>,
    params: { profileId: string; provider: string; mode: "api_key" | "oauth" | "token" },
  ) => ({
    ...cfg,
    auth: {
      ...(cfg.auth && typeof cfg.auth === "object" ? cfg.auth : {}),
      profiles: {
        ...((cfg.auth &&
        typeof cfg.auth === "object" &&
        "profiles" in cfg.auth &&
        cfg.auth.profiles &&
        typeof cfg.auth.profiles === "object"
          ? cfg.auth.profiles
          : {}) as Record<string, unknown>),
        [params.profileId]: { provider: params.provider, mode: params.mode },
      },
    },
  }),
}));

vi.mock("./onboard-helpers.js", () => ({
  openUrl,
}));

vi.mock("./openai-codex-oauth.js", () => ({
  loginOpenAICodexOAuth,
}));

vi.mock("./models/shared.js", () => ({
  loadValidConfigOrThrow,
  updateConfig,
}));

let modelsAuthLoginCommand: typeof import("./models/auth.js").modelsAuthLoginCommand;

function makeRuntime() {
  return {
    log: vi.fn(),
    error: vi.fn(),
    exit: vi.fn(),
  };
}

describe("modelsAuthLoginCommand built-in openai-codex", () => {
  const originalIsTTY = process.stdin.isTTY;

  beforeAll(async () => {
    ({ modelsAuthLoginCommand } = await import("./models/auth.js"));
  });

  beforeEach(() => {
    loadValidConfigOrThrow.mockReset();
    updateConfig.mockReset();
    resolveDefaultAgentId.mockReset();
    resolveAgentDir.mockReset();
    resolveAgentWorkspaceDir.mockReset();
    resolveDefaultAgentWorkspaceDir.mockReset();
    resolvePluginProviders.mockReset();
    createClackPrompter.mockReset();
    isRemoteEnvironment.mockReset();
    openUrl.mockReset();
    upsertAuthProfile.mockReset();
    logConfigUpdated.mockReset();
    loginOpenAICodexOAuth.mockReset();

    Object.defineProperty(process.stdin, "isTTY", {
      value: true,
      configurable: true,
    });

    loadValidConfigOrThrow.mockResolvedValue({});
    updateConfig.mockImplementation(async (mutator: (cfg: Record<string, unknown>) => unknown) =>
      mutator({}),
    );
    resolveDefaultAgentId.mockReturnValue("default");
    resolveAgentDir.mockReturnValue("/tmp/agent");
    resolveAgentWorkspaceDir.mockReturnValue("/tmp/workspace");
    resolveDefaultAgentWorkspaceDir.mockReturnValue("/tmp/workspace");
    resolvePluginProviders.mockReturnValue([]);
    createClackPrompter.mockReturnValue({
      note: vi.fn(async () => {}),
      progress: vi.fn(() => ({ update: vi.fn(), stop: vi.fn() })),
      select: vi.fn(),
      text: vi.fn(),
      confirm: vi.fn(),
    });
    isRemoteEnvironment.mockReturnValue(false);
    openUrl.mockResolvedValue(undefined);
  });

  afterEach(() => {
    Object.defineProperty(process.stdin, "isTTY", {
      value: originalIsTTY,
      configurable: true,
    });
  });

  it("logs in via the built-in OpenAI Codex OAuth flow without plugin providers", async () => {
    let writtenConfig: Record<string, unknown> | undefined;
    updateConfig.mockImplementation(async (mutator: (cfg: Record<string, unknown>) => unknown) => {
      writtenConfig = mutator({});
      return writtenConfig;
    });
    loginOpenAICodexOAuth.mockResolvedValue({
      access: "access-token",
      refresh: "refresh-token",
      expires: Date.now() + 60_000,
      email: "user@example.com",
      accountId: "acct-123",
    });
    const runtime = makeRuntime();

    await modelsAuthLoginCommand({ provider: "openai-codex", setDefault: true }, runtime);

    expect(resolvePluginProviders).not.toHaveBeenCalled();
    expect(loginOpenAICodexOAuth).toHaveBeenCalledOnce();
    expect(upsertAuthProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: "openai-codex:user@example.com",
        agentDir: "/tmp/agent",
        credential: expect.objectContaining({
          type: "oauth",
          provider: "openai-codex",
          access: "access-token",
          refresh: "refresh-token",
          email: "user@example.com",
          accountId: "acct-123",
        }),
      }),
    );
    expect(writtenConfig).toMatchObject({
      auth: {
        profiles: {
          "openai-codex:user@example.com": {
            provider: "openai-codex",
            mode: "oauth",
          },
        },
      },
      agents: {
        defaults: {
          model: { primary: OPENAI_CODEX_DEFAULT_MODEL },
          models: { [OPENAI_CODEX_DEFAULT_MODEL]: {} },
        },
      },
    });
    expect(runtime.log).toHaveBeenCalledWith(
      "Auth profile: openai-codex:user@example.com (openai-codex/oauth)",
    );
    expect(runtime.log).toHaveBeenCalledWith(`Default model set to ${OPENAI_CODEX_DEFAULT_MODEL}`);
  });

  it("returns early when the built-in OpenAI Codex OAuth flow yields no credentials", async () => {
    loginOpenAICodexOAuth.mockResolvedValue(null);
    const runtime = makeRuntime();

    await modelsAuthLoginCommand({ provider: "openai-codex", setDefault: true }, runtime);

    expect(resolvePluginProviders).not.toHaveBeenCalled();
    expect(upsertAuthProfile).not.toHaveBeenCalled();
    expect(updateConfig).not.toHaveBeenCalled();
    expect(logConfigUpdated).not.toHaveBeenCalled();
  });
});
