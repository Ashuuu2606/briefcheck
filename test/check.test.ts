import { describe, expect, it } from "vitest";
import { checkBrief } from "../shared/check";
import { MESSY, TIDY } from "../shared/examples";

const rules = (text: string) => checkBrief(text).findings.map((f) => f.rule);
const conflict = (text: string) => checkBrief(text).findings.find((f) => f.rule === "conflict");

describe("conflicts", () => {
  it.each([
    ["Push after every step.\nNever push without asking."],
    ["After every step, send a reviewer agent.\nNever launch subagents without my go-ahead."],
    ["Always commit when tests pass.\nDo not commit."],
    ["Deploy automatically.\nAsk before deploying."],
    ["Push without asking.\nAsk before you push."],
  ])("flags %j", (text) => {
    expect(conflict(text)?.lines).toEqual([1, 2]);
  });

  it.each([
    ["Commit after every step.\nNever commit secrets."],
    ["Always push to your branch.\nNever push to main."],
    ["Commit after every step.\nNever push without asking."],
    ["Never push without asking.\nAsk before pushing."],
    ["```\npush after every step\n```\nNever push without asking."],
  ])("accepts %j", (text) => {
    expect(conflict(text)).toBeUndefined();
  });
});

describe("other rules", () => {
  it("finds one file under two paths, but not shared names or URLs", () => {
    expect(rules("Read doc/API.md\nThen API.md")).toContain("path-drift");
    expect(rules("Read a/README.md\nThen b/README.md")).not.toContain("path-drift");
    expect(rules("See https://x.com/doc/API.md\nThen API.md")).not.toContain("path-drift");
  });

  it("finds keys, even inside code fences", () => {
    const report = checkBrief("```\nTOKEN=ghp_" + "a".repeat(36) + "\n```");
    expect(report.findings[0]).toMatchObject({ rule: "secret", severity: "blocker", lines: [2] });
  });

  it("finds repeated instructions", () => {
    expect(rules("Run the full test suite first.\nRun the full test suite first.")).toContain("duplicate");
  });

  it("flags an inserted section until it is filled in", () => {
    const missing = checkBrief("Do the thing.").findings.find((f) => f.rule === "no-done")!;
    const next = rules(`Do the thing.\n\n${missing.insert}`);
    expect(next).not.toContain("no-done");
    expect(next).toContain("placeholder");
  });
});

describe("reports", () => {
  it.each([["a"], ["a/"], ["a."], ["never push "], ["Rule one two three four five\n"]])("stays fast on 100 KB of %j", (unit) => {
    const start = performance.now();
    checkBrief(unit.repeat(100_000 / unit.length));
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("handles empty text", () => {
    expect(checkBrief("  \n")).toMatchObject({ verdict: "empty", findings: [] });
  });

  it("blocks the messy example and passes the tidy one", () => {
    expect(checkBrief(MESSY).verdict).toBe("fix-first");
    expect(checkBrief(TIDY)).toMatchObject({ verdict: "ready", findings: [] });
  });
});
