# Load test

`node tools/load.mjs [candidates] [readers]` runs whole exams against a throwaway server on one machine while others read the public pages.
`node tools/load.mjs --base https://host [readers] [seconds]` reads the public endpoints of a real host and writes nothing.
It exits 1 on a failed request, or a 95th percentile over 1 second.

## Results, 23 Dec 2026, a one-CPU sandbox shared with the load script

| Exams at once | Readers | Failed | Slowest 95th percentile | Verdict |
|---|---|---|---|---|
| 50 | 20 | 0 | 0.9 s (home page) | passes |
| 300 | 50 | 0 | 4.0 s (home page); 2.6 s (starting an exam) | too slow |

One save in the 300 run took 8.4 s; the cause is not yet known. Saves are retried by the phone, but look at this again on the real host. These numbers do not predict that host: **TODO** run both forms there before the pilot.
