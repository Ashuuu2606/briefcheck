# Briefcheck

Paste a `CLAUDE.md`, `AGENTS.md` or agent brief. Briefcheck points at the lines that contradict each other and the parts that are missing, before an agent runs on it.

It came from a research project where the agent rules were spread over several files. One rule said to send a reviewer agent after every step. Another said never to launch a subagent without approval. The brief and the interface contract also used different paths for the same file.

## What it checks

| Severity | Checks |
| --- | --- |
| Blocker | Two rules that disagree (pushing, committing, deploying, subagents, dependencies, comments), exposed keys |
| Gap | No end state, no test command, no limit on what may change, no approval rule, unfinished placeholders, one file under two paths |
| Note | Words that can't be checked, dates that go stale, repeated instructions, very long briefs |

The checks are pattern matches in [`shared/check.ts`](shared/check.ts), with no model call. They give the same answer every time and run on each keystroke in the browser. The cost is that they miss contradictions phrased in unusual ways, and rules wrapped over two lines.

## Use it from a script

```sh
curl --data-binary @CLAUDE.md https://<host>/api/check
```

The response has a `verdict` (`ready`, `gaps` or `fix-first`), `counts`, and `findings` with line numbers.

## Run it

```sh
npm install
npm test
npm run build && npm start   # http://localhost:3000
```

Set `DATABASE_URL` to a Postgres database to turn on share links. Everything else works without it. `TEST_DATABASE_URL` runs the API tests against Postgres.

On Replit: import the repository, add a PostgreSQL database, press Run, then Publish.

## Layout

- `shared/`: the checker, used by both the browser and the API
- `server/`: Express API and Postgres storage
- `client/`: React editor

A brief is stored only when someone creates a share link, and one that contains a key is refused. Anyone with a link can read that brief. Links don't expire yet.
