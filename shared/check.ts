export type Severity = "blocker" | "warning" | "note";

export interface Finding {
  rule: string;
  severity: Severity;
  lines: number[]; // 1-based; empty when the finding is about something absent
  title: string;
  fix: string;
  insert?: string; // section the editor can append
}

export interface Report {
  verdict: "empty" | "fix-first" | "gaps" | "ready";
  counts: Record<Severity, number>;
  findings: Finding[];
}

interface Sentence {
  line: number;
  text: string;
}

const LONG_BRIEF_WORDS = 2500;
const MAX_COMPARED = 1000; // duplicate search is quadratic, and the API is public

const SECRETS: [string, RegExp][] = [
  ["an Anthropic key", /\bsk-ant-[\w-]{16,}/],
  ["an API key", /\bsk-(?!ant-)[\w-]{20,}/],
  ["a GitHub token", /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,})/],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a Slack token", /\bxox[abprs]-[\w-]{10,}/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

const TOPICS: [string, string][] = [
  ["pushing", "push(?:es|ing)?"],
  ["committing", "commit(?:s|ting)?"],
  ["deploying", "deploy(?:s|ing)?"],
  ["using subagents", "(?:sub-?agents?|(?:reviewer|review|independent|separate|another)(?: \\w+)? agents?)"],
  ["adding dependencies", "(?:dependenc(?:y|ies)|packages|librar(?:y|ies))"],
  ["writing comments", "comments"],
];

const NEGATION = "(?:never|do not|don['’]t|must not|avoid|no)";
const ASKING = /\b(?:ask(?:ing|ed)?|approv(?:al|e|ed)|confirm(?:ation|ed)?|permission|go-ahead)\b/i;
const HABIT = /\b(?:always|automatically|immediately|freely|(?:after|on|for) (?:every|each)|every (?:step|change|time|file|function)|without (?:asking|approval|permission|confirmation))\b/i;

const VAGUE: [RegExp, string][] = [
  [/\bbest practices?\b/i, "Name the practice you mean, or link one file that shows it."],
  [/\bclean(?:,? \w+)? code\b/i, "Say what clean means here, such as no dead code or a function length limit."],
  [/\b(?:be perfect|make it perfect|flawless)\b/i, "Replace this with a check that can pass or fail."],
  [/\b(?:optimal|optimized|as fast as possible|performant)\b/i, "Give a number and the command that measures it."],
  [/\b(?:as needed|if necessary|when appropriate|where appropriate)\b/i, "State the condition, so the agent doesn't have to guess it."],
  [/\b(?:high[- ]quality|production[- ]ready|production[- ]grade)\b/i, "List what that requires: tests, error handling, a limit."],
];

const PLACEHOLDER = /\b(?:TODO|TBD|FIXME)\b|\[fill in[^\]]*\]|<(?:your|insert)[^>]*>/i;
const RELATIVE_DATE = /\b(?:today|yesterday|tomorrow|(?:last|next|this) (?:week|month|sprint)|recently)\b/i;
const COMMAND = /\b(?:test|lint|build|check|vet|tsc|pytest|typecheck)\b/i;
const SHARED_NAMES = /^(?:readme\.md|index\.\w+|package\.json|__init__\.py|main\.\w+|claude\.md|agents\.md|skill\.md)$/i;

type Stance = "forbid" | "ask" | "do";

function stanceOn(topic: string, sentence: string): Stance | null {
  if (!new RegExp(`\\b${topic}\\b`, "i").test(sentence)) return null;
  const negated = new RegExp(`\\b${NEGATION}\\b[^.,;]*?\\b${topic}\\b(.*)`, "i").exec(sentence);
  if (negated) {
    const rest = negated[1].trim();
    if (/^(?:\w+ ){0,3}(?:without|unless|until)\b/i.test(rest) && ASKING.test(rest)) return "ask";
    // "Never commit secrets" limits what is committed. It doesn't forbid committing.
    return /^(?:$|[.,;:!)]|yourself|anything|at all)/i.test(rest) ? "forbid" : null;
  }
  if (/\bwithout (?:asking|approval|permission|confirmation)\b/i.test(sentence)) return "do";
  if (ASKING.test(sentence)) return "ask";
  return HABIT.test(sentence) ? "do" : null;
}

function findConflicts(sentences: Sentence[]): Finding[] {
  const findings: Finding[] = [];
  for (const [name, pattern] of TOPICS) {
    const first: Partial<Record<Stance, Sentence>> = {};
    for (const s of sentences) {
      const stance = stanceOn(pattern, s.text);
      if (stance) first[stance] ??= s;
    }
    const limit = first.forbid ?? first.ask;
    if (!first.do || !limit) continue;
    findings.push({
      rule: "conflict",
      severity: "blocker",
      lines: [first.do.line, limit.line].sort((a, b) => a - b),
      title: `Two rules disagree about ${name}`,
      fix: first.forbid
        ? "One line makes it routine and another forbids it. Keep one, or write the exception into the rule."
        : "One line makes it routine and another requires asking. Say which cases are already approved.",
    });
  }
  return findings;
}

function findDuplicates(sentences: Sentence[]): Finding[] {
  const seen: { line: number; words: Set<string> }[] = [];
  const findings: Finding[] = [];
  for (const { line, text } of sentences) {
    const words = new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
    if (words.size < 5) continue;
    const twin = seen.find((s) => {
      const common = [...words].filter((w) => s.words.has(w)).length;
      return common / (words.size + s.words.size - common) >= 0.8;
    });
    if (twin) {
      findings.push({
        rule: "duplicate",
        severity: "note",
        lines: [twin.line, line],
        title: "The same instruction appears twice",
        fix: "Keep one copy. Two copies drift apart when only one gets edited.",
      });
    } else if (seen.length < MAX_COMPARED) {
      seen.push({ line, words });
    }
  }
  return findings;
}

function findPathDrift(lines: string[]): Finding[] {
  const byName = new Map<string, Map<string, number>>();
  lines.forEach((text, i) => {
    const local = text.replace(/https?:\/\/\S+/g, "");
    for (const [match] of local.matchAll(/(?<![\w./-])[\w./-]{1,200}\.[a-z]{1,5}\b/gi)) {
      const path = match.replace(/^\.\//, "");
      const name = path.split("/").pop()!;
      if (SHARED_NAMES.test(name)) continue;
      const paths = byName.get(name) ?? new Map<string, number>();
      if (!paths.has(path)) paths.set(path, i + 1);
      byName.set(name, paths);
    }
  });
  return [...byName.values()]
    .filter((paths) => paths.size > 1)
    .map((paths) => ({
      rule: "path-drift",
      severity: "warning",
      lines: [...new Set(paths.values())],
      title: `One file, ${paths.size} paths: ${[...paths.keys()].join(" and ")}`,
      fix: "Use the full path everywhere. If these are different files, say so.",
    }));
}

function findMissing(text: string, code: string): Finding[] {
  const missing: Finding[] = [];
  const add = (rule: string, title: string, fix: string, insert: string) =>
    missing.push({ rule, severity: "warning", lines: [], title, fix, insert });

  if (!/definition of done|\b(?:done|finished|complete) when\b|success criteria|acceptance criteria/i.test(text)) {
    add("no-done", "Nothing says when the work is done", "Without an end state, the agent stops early or keeps going.",
      "## Definition of done\n\n- [fill in: what must be true when this is finished]");
  }
  if (!COMMAND.test(code)) {
    add("no-verify", "No command to check the work", "Give the exact test or build command, in backticks.",
      "## Check your work\n\nRun this before saying you are finished:\n\n```sh\n[fill in: command that tests the change]\n```");
  }
  if (!/\bonly (?:change|edit|touch|modify|work)|\b(?:do not|don['’]t|never) (?:touch|change|edit|modify)|out of scope/i.test(text)) {
    add("no-scope", "No limit on what it may change", "Name the folders it can edit and the ones it must leave alone.",
      "## Scope\n\n- Only change [fill in: folders or files]\n- Do not touch [fill in: folders or files]");
  }
  if (!/\bask\b.{0,40}\b(?:before|first)\b|without (?:asking|approval|permission)|\b(?:do not|don['’]t|never) (?:push|deploy|publish|send)/i.test(text)) {
    add("no-boundary", "No line about what needs your approval", "Pushing, deploying and deleting are hard to undo. Say who decides.",
      "## Ask first\n\n- Ask before pushing, deploying or deleting anything.");
  }
  return missing;
}

const ORDER: Record<Severity, number> = { blocker: 0, warning: 1, note: 2 };

export function checkBrief(text: string): Report {
  const counts = { blocker: 0, warning: 0, note: 0 };
  if (!text.trim()) return { verdict: "empty", counts, findings: [] };

  const lines = text.split(/\r?\n/);
  const findings: Finding[] = [];
  const prose: string[] = [];
  const sentences: Sentence[] = [];
  let code = "";
  let fenced = false;

  lines.forEach((raw, i) => {
    const line = i + 1;
    for (const [what, pattern] of SECRETS) {
      if (pattern.test(raw)) {
        findings.push({
          rule: "secret", severity: "blocker", lines: [line],
          title: `This looks like ${what}`,
          fix: "Remove it and rotate the key. Refer to an environment variable by name.",
        });
      }
    }
    if (PLACEHOLDER.test(raw)) {
      findings.push({
        rule: "placeholder", severity: "warning", lines: [line],
        title: "Unfinished placeholder", fix: "Fill this in, or delete the line. An agent will guess.",
      });
    }
    if (/^\s*(?:```|~~~)/.test(raw)) {
      fenced = !fenced;
      prose.push("");
      return;
    }
    if (fenced) {
      code += raw + "\n";
      prose.push("");
      return;
    }
    code += [...raw.matchAll(/`([^`]+)`/g)].map((m) => m[1]).join("\n") + "\n";
    prose.push(raw);
    for (const [pattern, fix] of VAGUE) {
      const hit = pattern.exec(raw);
      if (hit) findings.push({ rule: "vague", severity: "note", lines: [line], title: `“${hit[0]}” can't be checked`, fix });
    }
    const date = RELATIVE_DATE.exec(raw);
    if (date) {
      findings.push({
        rule: "relative-date", severity: "note", lines: [line],
        title: `“${date[0]}” will go stale`, fix: "Write the date. The file outlives the week you wrote it.",
      });
    }
    if (!/^\s*#/.test(raw)) {
      for (const part of raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").split(/(?<=[.!?;])\s+/)) {
        if (part.trim()) sentences.push({ line, text: part.trim() });
      }
    }
  });

  findings.push(
    ...findConflicts(sentences),
    ...findDuplicates(sentences),
    ...findPathDrift(prose),
    ...findMissing(text, code),
  );

  const words = text.trim().split(/\s+/).length;
  if (words > LONG_BRIEF_WORDS) {
    findings.push({
      rule: "long", severity: "note", lines: [],
      title: `${words.toLocaleString("en-US")} words is a lot to load every session`,
      fix: "Move reference material to separate files and link to them.",
    });
  }

  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || (a.lines[0] ?? Infinity) - (b.lines[0] ?? Infinity) || 0);
  for (const f of findings) counts[f.severity]++;
  const verdict = counts.blocker ? "fix-first" : counts.warning ? "gaps" : "ready";
  return { verdict, counts, findings };
}
