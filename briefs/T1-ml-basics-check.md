# T1: check the ml-basics learning page live, and update its checked date

Branch: `chatgpt/t1-ml-basics-check`, from the current head of `v2`. Allowance: 0 bytes of code (one date changes). Needs a way to load web pages live.

## Why
Each skill in `content/skills.json` has a `learn` link (a free resource students are sent to) with a `checked` date: the day a person last opened the page and saw it was live and still taught the skill. The ml-basics page was last checked on 2026-10-27, and the Claude chat that tried to re-check it could only fetch a stored copy dated 27 Oct. The owner asked you to do it.

## What to do
1. Open https://developers.google.com/machine-learning/crash-course in a way that gives you the LIVE page today, not a cached or stored copy. If your tool reports that it fetched a stored or cached copy, or you cannot tell, treat the page as NOT checked.
2. Confirm all three: the page loads; it is still Google's Machine Learning Crash Course; it still covers the basics of machine learning that the skill `ml-basics` ("what a model is, training and testing, overfitting" style content) needs. Look at the course's list of modules and say what you saw.
3. Only if you confirmed all three from a live page: in `content/skills.json`, change `"checked": "2026-10-27"` for `ml-basics` to today's date in the form `YYYY-MM-DD` (use the date you actually did this, not an assumed one).
4. If you could not confirm it live, or anything changed (a redirect, a new address, a paywall, a different course, the page is gone): change nothing in the file, and describe exactly what you saw in your report. Suggest up to two replacement free resources (name, address, why), but do not put them in the file.

## Do not
- Change any other line of `content/skills.json`: not `url`, `label`, `reviewBy`, nor any other skill. Keep the file's exact formatting and line endings.
- Touch any other file except your report and the board row.

## Report extras
Say which tool you used, whether it showed a retrieval date or a "stored copy" notice, and paste the module names you saw. If you could check them live and want to, list (do not change) any other `learn` link that did not load.
