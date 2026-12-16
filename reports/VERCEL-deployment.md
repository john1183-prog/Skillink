# Report: Vercel deployment verification

- Vercel project: `skillink` (`prj_vk7tuiNk6QrmSiNrOO1xCTiSVief`)
- Git repository: `john1183-prog/Skillink`
- Checked: 2026-12-16

## Framework detection

The application is a no-framework static PWA. It is not a Next.js application. The Vercel project had an incorrect saved framework override of `nextjs`, which caused `NEXT_NO_VERSION` on deployments even though the repository's `vercel.json` explicitly sets `"framework": null`.

Changed the Vercel project setting to `framework: null`. This is a dashboard/project setting change only; no repository source or deployment config file was changed for it.

## Verified deployment

Created a non-production preview from the actual application branch `v2`, commit `1cae5689c9f20299fc2a333342ed0e731aa562d4`.

- URL: https://skillink-8bunyph78-johns-projects-d88c9110.vercel.app
- Deployment: `dpl_EMAax7jWEKhUbyCFNjsHkgv4PTnr`
- Status: `READY`
- Framework: no framework (`null`)
- Build: `node scripts/stamp.js`
- Output: `dist`
- Node: 22.x
- HTTP checks: `/`, `/version.json`, and `/js/main.js` all returned HTTP 200.
- Build stamp: `70a83cfa01`, 67 files precached.

Also created a preview from `main` commit `57290e1108923736c8d7bfff42a6b9e647193262`; it reached `READY` and the root, build metadata and main JS returned HTTP 200.

The existing production deployment on `main` was already `READY`. No production promotion, alias reassignment, or production-domain change was made.

## Important branch note

The `comms` branch is a documentation-only handoff branch (README, RULES, board, briefs and reports). It does not contain the app's `package.json`, `scripts/stamp.js`, or `web/` tree. A manual deployment attempt from `comms` therefore failed because the configured build command could not find `scripts/stamp.js`. This is not an application-branch failure. Do not deploy `comms`; deploy `main` or `v2` (or a task branch based on `v2`).

## Scope and limitations

- Vercel successfully serves the static frontend.
- This verifies the frontend build and key static assets, not full end-to-end application behaviour or backend availability.
- The project architecture includes a persistent Node.js backend and SQLite storage. Vercel's static frontend deployment does not, by itself, host that persistent backend/database. Keep the backend on its intended persistent host and verify the configured API origin separately.
- The four task PRs each also received READY Vercel previews:
  - T1: https://skillink-2yg7mri6o-johns-projects-d88c9110.vercel.app
  - T2: https://skillink-hnkrzhnyd-johns-projects-d88c9110.vercel.app
  - T3: https://skillink-3hda8x1wy-johns-projects-d88c9110.vercel.app
  - T4: https://skillink-18n7jkrh1-johns-projects-d88c9110.vercel.app

No PRs were merged. The four task PRs remain open for Claude's review.
