# Working on ZZU Thrift

- Use [Graphify](https://github.com/Graphify-Labs/graphify) to trace callers and shared dependencies before changing a feature. Check the source and tests for details the graph misses. Refresh the local code graph with `graphify update .` when needed. Keep generated output local.
- Follow [Ponytail](https://github.com/DietrichGebert/ponytail) when choosing a solution. Reuse existing components and helpers, keep changes focused, and preserve privacy, security and accessibility.
- Use the relevant [Agent Skills](https://github.com/addyosmani/agent-skills) workflow. For a bug, reproduce it in a test, fix it, run the affected checks, and report anything left unverified.

## Local checks

- In `backend/`, run `uv run --extra dev ruff check .` and `uv run --extra dev python -m pytest`.
- In `frontend/`, install dependencies with `npm ci`, then run `npm test` and `npm run build`. For browser tests, use `npx playwright install chromium` and `npm run test:e2e`. The zoom test uses a Chromium extension.
- The sign-in browser tests mock email requests. Verify mail delivery separately before claiming it works in production.
