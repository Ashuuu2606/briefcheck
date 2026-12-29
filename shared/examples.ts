export const MESSY = `# Cache project: agent brief

Add an admission filter to the broker's match cache.
The contract with the policy team is in doc/CACHE_INTERFACE.md.

## Rules

- Write clean code and follow best practices.
- After every step, send an independent reviewer agent to look for bugs.
- Commit in small steps with a short message.
- Never launch subagents without my go-ahead.
- Every mechanism has its own switch, off by default.

## Tasks

1. Read CACHE_INTERFACE.md, which changed last week.
2. Build the filter behind a switch.
3. Make lookups optimal.
4. TODO: benchmark plan
`;

export const TIDY = `# Cache project: agent brief

Add an admission filter to the broker's match cache.
The contract with the policy team is in \`doc/CACHE_INTERFACE.md\`.

## Rules

- Only change \`server/cache.go\` and its test file.
- The filter has its own switch, off by default.
- After every step, send an independent reviewer agent to look for bugs.
- Ask before pushing.

## Check your work

\`\`\`sh
go test ./server -race -run TestCache
\`\`\`

## Definition of done

- A lookup never returns a stale result.
- With the switch off, every existing test passes unchanged.
- With 50% one-time subjects, throughput is at least 1.5x the baseline.
`;
