# Review notes, chat 12

# T14, first pull request (22 Dec 2026)

The screens matched the brief and the report was accurate about what had not been run. Fixed in review:
- **Every signed-in student saw "You have 0 of N".** `cachedBadges()` returns bare badges; `statesFor` wants `{ badge }` per skill. Before using a helper's result, read what the function that takes it expects.
- With no passport on a new phone the count was a guess. Now no count is shown.
- `replaceChildren` was handed `null` again, which prints the word "null" (see RULES section 3). A test caught it.
- A long title or company with no spaces pushed the page sideways.
- A report error said "Jobs could not be loaded". The list waited for the server before showing its loading state. A skill missing from an older catalogue would have broken the screen. `postedBy` is now shown.

Browser checks are in `tools/share.py`.

# Taken over by Claude (22 Dec 2026)

The T14 screens and the fixes above landed in bcc47c1. The same commit has the rest of T13 (comment lines left out of the build, E134), /insights/market and the recruiter listings screen (T15).
