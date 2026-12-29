# Briefcheck

Checks agent instruction files for contradictions and gaps. See `README.md` for behavior.

## Rules

- Only change `shared/`, `server/`, `client/` and `test/` unless the task names another file.
- Keep `shared/check.ts` free of browser and Node APIs. Both sides import it.
- Every new check needs one test that triggers it and one near miss that doesn't.
- Never store a brief except through `POST /api/briefs`.
- Ask before adding a package, pushing or deploying.

## Check your work

```sh
npm test && npm run build
```

## Definition of done

- The command above passes.
- `TIDY` in `shared/examples.ts` still has no findings.
- UI changes were looked at in a browser at 1280 px and 500 px wide.
