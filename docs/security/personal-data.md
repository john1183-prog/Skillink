# Personal data inventory and retention

Decided in chat 1 (3 Dec 2026). Written to support the Nigeria Data Protection Act 2023 principles of purpose limitation, storage limitation and deletion on request. It is an engineering inventory, not legal advice: a Nigerian lawyer reviews it before the pilot (backlog). The retention periods below are proposals that chat 1 logged as decisions; change them in this file and in `docs/DECISIONS.md` together.

Deleting an account (`DELETE /me`) removes every row in the "removed with the account" column in one transaction. Backups age out within 35 days, so a deleted account can exist in a backup for up to 35 days and is never restored without being deleted again.

| Data | Where | Whose | Why we hold it | Seen by | Kept for | At account deletion |
|---|---|---|---|---|---|---|
| Email address | `users.email` | everyone | sign in, send codes and invites | the owner; staff only through support tools | while the account exists | removed |
| Password hash (scrypt) | `users.password_hash` | optional | password sign-in | no one | while the account exists | removed |
| Name, institution, level | `users.profile` | everyone | show on the passport and in search | owner; recruiters only the name and badges the candidate chose to show | while the account exists | removed |
| Role | `users.role` | everyone | decide what the account can do | the owner, staff | while the account exists | removed |
| Sign-in code (hashed) | `login_codes` | anyone who asks | prove the email | no one | 10 minutes; expired rows deleted daily | not tied to an account |
| Session, device text | `sessions` | signed-in users | stay signed in; show "your devices" | the owner | 90 days, then deleted | removed |
| Practice results, progress | `sync_items` | candidates | resume across devices | the owner | while the account exists | removed |
| Attempts, papers, answers, timing | `attempts`, `attempt_items`, `answers` | candidates | grade, contest, detect cheating | the owner (result only); staff in a hold or contest | 24 months after the result is final; one that earned a badge is kept as long as the badge (E136) | removed |
| Integrity signals | `attempts.signals` | candidates | decide whether to hold a result | staff | with the attempt | removed |
| Holds and contests, with replies | `holds`, `contests` | candidates | human review | the owner, staff | with the attempt | removed |
| Extra-time setting (25, 50 or 100 percent) | `users.extra_time_pct` | candidates | give a longer exam clock without asking a reason | the owner; the server when a paper is issued. Never staff screens, badges, share pages or recruiters. The audit log records that it changed, not the amount | with the account | removed with the account |
| Bank version per skill | `bank_versions` | the system | record which pool a paper was drawn from | staff, badges | permanent, holds no personal data | n/a |
| Badges | `badges` | candidates | the credential | the owner; anyone holding a share link for the badges chosen | until 24 months after expiry | removed |
| Issue, renewal and revoke log | `badge_log` | the system | build the signed status list; prove what happened to a badge | admins | 24 months, then deletable; insert-only | kept: a random badge id and a list position, no user id, so a copy of a token stops verifying once its person is gone |
| Signing keys (public halves) | `signing_keys` | the system | let anyone check a badge | the public, at `/.well-known/skillink-keys.json` | permanent, so old badges still verify | not personal data. The private key is a server secret, never in the database |
| Share links and open times | `share_links`, `link_opens` | candidates | let a person share a passport; show how many opened it (never who) | the owner | until 30 days after the link expires | removed |
| Whether I can be found, handle, badges shown | `candidate_visibility` | candidates | search by recruiters who were approved | the owner; approved recruiters see only the chosen badges | while the account exists | removed |
| Employers that viewed me | `employer_views` | candidates | the "Seen by" list | the owner (employer name and date) | 12 months | removed |
| Employers I blocked | `employer_blocks` | candidates | keep blocks | the owner | while the account exists | removed |
| Invitations | `invites` | candidates | the invite and its status | the owner; the sending employer sees only that it was sent | 12 months | removed |
| Employer details, CAC number, decision reason | `employers` | recruiters | check who is hiring | the owner, admins | while the account exists | removed |
| Shortlist | `shortlist_entries` | recruiters | the recruiter\u2019s list | the owner | while the account exists | removed (also when a candidate is deleted) |
| Recent checks | `recruiter_checks` (points at the person by id; failed checks are not kept) | recruiters | the "recent checks" list | the owner | 12 months | removed |
| Reports | `reports` | the reporter | handle problems | staff | 24 months after the decision | kept, with the reporter removed |
| Audit log | `audit_log` | staff and subjects, by id only | accountability | admins | 24 months, then deletable | kept: it holds ids, codes and reasons, never names or emails, and `actor_id` has no key back to a person once the account is gone |
| Event counts | `event_counts` | no one | product counts | admins | 24 months | not personal data |
| Rate-limit counters | `rate_buckets` | everyone who calls the API | slow down guessing and abuse | no one | the length of the limit window (at most an hour); expired rows are swept | not tied to an account: the keys are SHA-256 hashes of the limit name and the address or email, so nothing readable is stored |
| Server logs | process output | no one | find faults | the builder | 14 days, with emails, tokens and codes removed (`server/lib/log.js`) | not tied to an account |
| School address | `users.school_email`, `school_codes` | candidates who add one | raise the identity level on badges (E140) | the person only | until removed or the account is deleted; codes 10 minutes | removed |
| Usage counts | `event_counts` | nobody in particular | see what is used and what fails (E18) | the builder | 24 months; day, name and browser family only | nothing to remove |
| Withdrawal list | `withdrawals.jsonl`, beside the database and with the backups | people who deleted or withdrew something | repeat it after a restore (E137) | the builder | 40 days; random ids and times only | the id of the deleted account stays for 40 days |
| Backups | encrypted snapshots, different provider | everyone | recover from loss | the builder | 35 days | ages out |
| Email provider records | Resend (processor) | everyone we email | deliver codes and invites | the builder, the provider | 30 days of email and log data on the self-serve plans, stored in the United States (resend.com/security/gdpr, read 24 Dec 2026) | request deletion from the provider |
| Question review notes | `item_reviews.note` | reviewers; should name nobody else | record why a question was passed or sent back, and tell its author | staff, the author | as long as the question's history; never write about a person in one | the note stays with the question, with the writer's random id |

## Never collected
Phone numbers, home addresses, government ids, photographs, and any marker that follows a person across sites. Share-link opens record a time only. Analytics are counts by day, event and browser family.

## Who may read personal data
Only the person, the staff role named above for a stated task, and the builder through the database. Every staff write is in the audit log. Reads by staff are logged for holds, contests and the employer list (since chat 10): one `queue.read` or `employers.read` row names the ids that were shown, never the content. Reading the audit log is logged too (`audit.read`, first page of a search only, and `audit.exported`).

## Your rights, in the app
Download my data (`GET /me/export`, Settings) gives a JSON file of every group in the table above that belongs to the person, without the password hash, sign-in tokens, other people’s data or staff names. Delete my data (`DELETE /me`, Settings) removes the rows marked "removed" in one transaction; `test/staff-tools.test.js` checks every table that names a person afterwards. Staff screens never show an email address: employers show only the domain of the owner’s address, and holds, contests and reports show no address or name at all.
