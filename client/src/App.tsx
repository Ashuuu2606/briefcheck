import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { checkBrief, type Finding, type Report } from "../../shared/check";
import { MESSY, TIDY } from "../../shared/examples";

const VERDICT: Record<Report["verdict"], string> = {
  empty: "Paste a brief to check it",
  "fix-first": "Fix this before you run it",
  gaps: "Usable, with gaps",
  ready: "Ready to hand over",
};

const LABEL = { blocker: "Blocker", warning: "Gap", note: "Note" } as const;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function summary({ verdict, counts }: Report) {
  if (verdict === "empty") return "It works on CLAUDE.md, AGENTS.md or any set of instructions.";
  const parts = [
    counts.blocker && plural(counts.blocker, "blocker"),
    counts.warning && plural(counts.warning, "gap"),
    counts.note && plural(counts.note, "note"),
  ].filter(Boolean);
  return parts.join(", ") || "None of the checks found a problem.";
}

export function App() {
  const [text, setText] = useState(MESSY);
  const [active, setActive] = useState<Finding | null>(null);
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const deferred = useDeferredValue(text);
  const report = useMemo(() => checkBrief(deferred), [deferred]);
  const lines = text.split("\n");

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then((s) => setSharing(s.sharing)).catch(() => {});
    const id = /^\/b\/([\w-]+)$/.exec(location.pathname)?.[1];
    if (!id) return;
    setText("");
    fetch(`/api/briefs/${id}`)
      .then(async (r) => (r.ok ? setText((await r.json()).text) : setMessage("There is no brief at this link.")))
      .catch(() => setMessage("The shared brief didn't load. Refresh to try again."));
  }, []);

  const marks = new Map<number, Finding["severity"]>();
  for (const f of [...report.findings].reverse()) for (const n of f.lines) marks.set(n, f.severity);

  function load(next: string) {
    setText(next);
    setActive(null);
    setMessage("");
    if (location.pathname !== "/") history.replaceState(null, "", "/");
  }

  function jump(f: Finding) {
    const el = editor.current;
    if (!el || !f.lines.length) return;
    const start = lines.slice(0, f.lines[0] - 1).join("\n").length + (f.lines[0] > 1 ? 1 : 0);
    el.focus({ preventScroll: true });
    el.setSelectionRange(start, start + lines[f.lines[0] - 1].length);
    document.getElementById(`line-${f.lines[0]}`)?.scrollIntoView({ block: "center" });
  }

  async function share() {
    setMessage("Saving…");
    try {
      const res = await fetch("/api/briefs", { method: "POST", headers: { "Content-Type": "text/plain" }, body: text });
      const data = await res.json();
      if (!res.ok) return setMessage(data.error);
      history.replaceState(null, "", `/b/${data.id}`);
      await navigator.clipboard.writeText(location.href).then(
        () => setMessage("Link copied. Anyone with it can read this brief."),
        () => setMessage("Saved. Copy the link from the address bar."),
      );
    } catch {
      setMessage("The link wasn't saved. Check your connection and try again.");
    }
  }

  return (
    <>
      <header>
        <h1>Briefcheck</h1>
        <p>Find the contradictions and gaps in your agent's instructions before it runs on them.</p>
        <nav aria-label="Brief">
          <button onClick={() => load(MESSY)}>Messy example</button>
          <button onClick={() => load(TIDY)}>Tidy example</button>
          <button onClick={() => { load(""); editor.current?.focus(); }}>Clear</button>
          {sharing && <button className="primary" onClick={share} disabled={!text.trim()}>Copy share link</button>}
        </nav>
        <p className="message" role="status">{message}</p>
      </header>

      <main>
        <div className="editor">
          <div className="backdrop" aria-hidden="true">
            {lines.map((line, i) => (
              <div key={i} id={`line-${i + 1}`} className={`${marks.get(i + 1) ?? ""} ${active?.lines.includes(i + 1) ? "active" : ""}`}>
                {line || "\u200b"}
              </div>
            ))}
          </div>
          <textarea
            ref={editor}
            aria-label="Agent brief"
            placeholder="Paste your CLAUDE.md here"
            spellCheck={false}
            value={text}
            onChange={(e) => { setText(e.target.value); setActive(null); }}
          />
        </div>

        <section aria-label="Findings">
          <div className={`verdict ${report.verdict}`} aria-live="polite">
            <h2>{VERDICT[report.verdict]}</h2>
            <p>{summary(report)}</p>
          </div>
          <ul>
            {report.findings.map((f, i) => (
              <li key={`${f.rule}-${i}`} className={f.severity} onMouseEnter={() => setActive(f)} onMouseLeave={() => setActive(null)}>
                <p className="where">
                  <span>{LABEL[f.severity]}</span>
                  {f.lines.length > 0 && (
                    <button onClick={() => jump(f)} onFocus={() => setActive(f)} onBlur={() => setActive(null)}>
                      {f.lines.length > 1 ? "Lines" : "Line"} {f.lines.join(" and ")}
                    </button>
                  )}
                </p>
                <h3>{f.title}</h3>
                <p>{f.fix}</p>
                {f.insert && <button onClick={() => setText(`${text.trimEnd()}\n\n${f.insert}\n`)}>Add a section</button>}
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer>
        <p>Checks run in your browser. Your text is only sent when you copy a share link. The rules are pattern matches, so read the findings with judgment.</p>
        <p>From a script or an agent:</p>
        <code>curl --data-binary @CLAUDE.md {location.origin}/api/check</code>
      </footer>
    </>
  );
}
