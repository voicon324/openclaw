import { describe, expect, it } from "vitest";
import { resolveSkillsPromptForRun } from "./skills.js";
import type { SkillEntry } from "./skills/types.js";

describe("resolveSkillsPromptForRun", () => {
  it("prefers snapshot prompt when available", () => {
    const prompt = resolveSkillsPromptForRun({
      skillsSnapshot: { prompt: "SNAPSHOT", skills: [] },
      workspaceDir: "/tmp/openclaw",
    });
    expect(prompt).toBe("SNAPSHOT");
  });
  it("builds prompt from entries when snapshot is missing", () => {
    const entry: SkillEntry = {
      skill: {
        name: "demo-skill",
        description: "Demo",
        filePath: "/app/skills/demo-skill/SKILL.md",
        baseDir: "/app/skills/demo-skill",
        source: "openclaw-bundled",
        disableModelInvocation: false,
      },
      frontmatter: {},
    };
    const prompt = resolveSkillsPromptForRun({
      entries: [entry],
      workspaceDir: "/tmp/openclaw",
    });
    expect(prompt).toContain("<available_skills>");
    expect(prompt).toContain("/app/skills/demo-skill/SKILL.md");
  });

  it("keeps hidden home skill paths absolute in the prompt", () => {
    const home = process.env.HOME ?? "/Users/tester";
    const entry: SkillEntry = {
      skill: {
        name: "quant-expert",
        description: "Managed quant skill",
        filePath: `${home}/.openclaw/skills/quant-expert/SKILL.md`,
        baseDir: `${home}/.openclaw/skills/quant-expert`,
        source: "openclaw-managed",
        disableModelInvocation: false,
      },
      frontmatter: {},
    };
    const prompt = resolveSkillsPromptForRun({
      entries: [entry],
      workspaceDir: "/tmp/openclaw",
    });
    expect(prompt).toContain(`${home}/.openclaw/skills/quant-expert/SKILL.md`);
    expect(prompt).not.toContain("~/.openclaw/skills/quant-expert/SKILL.md");
  });

  it("prioritizes workspace skills ahead of managed skills in the prompt", () => {
    const entries: SkillEntry[] = [
      {
        skill: {
          name: "quant-expert",
          description: "Managed quant skill",
          filePath: "/Users/tester/.openclaw/skills/quant-expert/SKILL.md",
          baseDir: "/Users/tester/.openclaw/skills/quant-expert",
          source: "openclaw-managed",
          disableModelInvocation: false,
        },
        frontmatter: {},
      },
      {
        skill: {
          name: "trading_reporting",
          description: "Workspace TradingAgents skill",
          filePath: "/workspace/skills/trading-reporting/SKILL.md",
          baseDir: "/workspace/skills/trading-reporting",
          source: "openclaw-workspace",
          disableModelInvocation: false,
        },
        frontmatter: {},
      },
    ];
    const prompt = resolveSkillsPromptForRun({
      entries,
      workspaceDir: "/workspace",
    });
    expect(prompt.indexOf("trading_reporting")).toBeLessThan(prompt.indexOf("quant-expert"));
  });
});
