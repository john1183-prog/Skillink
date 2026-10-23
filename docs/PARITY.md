# Feature parity with the demo

The demo is kept at the `demo-v1` tag. This table tracks every screen and feature it had, so nothing
important is dropped by accident. Milestones are named, not numbered, because the order can change.

| Demo feature | Version 2 | Status |
| --- | --- | --- |
| Landing page | First-run welcome inside the app; a public marketing page later | Planned: accounts |
| Login, signup, forgot password, reset password, verify email | One sign-in screen (email and password); Create account, Forgot password and email verification share one emailed-code step | Done |
| Onboarding: welcome, academic details, goals | Optional, skippable questions asked just in time, kept on the device until sign-in | Planned: content packs |
| Dashboard | Home with the readiness ring and next steps | Skeleton done; real data with the learn loop |
| Career compass: test, results, career detail | Deterministic compass that works offline | Planned: learn loop |
| Skill gap analysis with radar chart | Same, with the radar drawn in plain SVG | Planned: learn loop |
| Roadmap | Roadmap with milestones | Skeleton screen done; real roadmaps in content packs |
| Assessment: intro, timed quiz, result | Offline practice, then timed badge exams graded by the server | Practice done; exams planned |
| Verified stamp moment and confetti | Rebuilt in SVG and CSS, no library | Planned: exams |
| Passport | Signed badges, share link, public verify page | Planned: passport |
| Opportunities list and detail | Curated opportunities with apply links; recruiter-posted later | Planned (was missing from the plan, now added) |
| AI assistant: CV, cover letter, interview coach | Optional online AI coach through a rate-limited server route | Planned (was missing from the plan, now added) |
| Profile view and edit | Name, school, level, autosaved on the device and to the account | Done (goals and links later) |
| Settings: account, security, notifications | Email and sign-out, delete my data, devices and sessions, notification opt-ins; glass-effects setting | Account, devices, password, delete my data and glass setting done; notifications planned |
| Dark and light theme | Light first, dark later (decided) | Later |
| Sidebar, top bar, mobile nav | Glass tab bar on phones; centered column on wide screens; sidebar only for recruiter and institution portals | Done / later |
| Buttons, cards, badges, toasts, inputs | CSS classes in `app.css` | Done except inputs |
| Zustand stores | Tiny store plus IndexedDB | Done |
| Python quiz (10 questions) | Reviewed, then kept as practice content | Planned: content packs |
| Careers: data analyst, embedded systems, renewable energy | Part of the ten seed careers | Planned: content packs |
| Demo banner and demo persona | Dropped. They existed only because the demo had no backend | Dropped |
| 3D constellation and skill orbs (Three.js) | Dropped for weight; a light SVG visual may replace it | Dropped |
| Count-up and fade animations | CSS only, respecting reduced motion | Planned |
