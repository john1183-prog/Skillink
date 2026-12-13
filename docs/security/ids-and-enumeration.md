# Ids and account enumeration

Decided in chat 1 (3 Dec 2026). Tests that enforce each rule are named in brackets.

## Ids
1. Every id is random and unordered: user, session and record ids are UUID v4; public ids (share links `/p/:id`, badges `/b/:id`) are 16 random bytes, base64url (E7). Nothing sequential is ever shown. `badges.seq` is internal; the signed status list uses positions, never ids, and a position is never reused.
2. Recruiters never see a user id. They see a `handle`, a separate random id that resolves only while the candidate is discoverable and has not blocked that employer. Turning visibility off makes every old handle and shortlist entry stop resolving. [planned: chat 11 tests]
3. An id is not a permission. Only `public-id` endpoints rely on an id being secret. Every other lookup is scoped by owner in the query itself (`WHERE id = ? AND user_id = ?`), never fetched first and checked after. [authz.test.js, per endpoint, as each is built]
4. A record that exists but is not yours returns `not_found`, with the same body as a record that does not exist. No endpoint answers `forbidden` for a missing ownership. [contract rule, tested per endpoint]
5. Nobody\u2019s email is returned to anyone but its owner. Invites go to candidates by email from the server and name an employer, never the other way round.

## Account enumeration
Nobody should be able to ask Skillink whether an email has an account.
1. `POST /auth/request` gives the same body and status for known and unknown emails, and does the same work (a code is made and an email is sent either way). [enumeration.test.js]
2. `POST /auth/verify` fails the same way whether or not the account exists: a missing code and an expired one are both `expired`. A new account is created only after the code proves the person holds the email, so `isNew` tells the caller nothing they did not already know.
3. `POST /auth/login` answers `invalid_credentials` for an unknown email, a wrong password, an account with no password and a staff account, and spends the same time on all of them (a dummy hash is checked when there is no real one). [server.test.js]
4. The door never reveals an account. An existing email keeps its role whichever door it uses, and nobody is told they used the wrong door.
5. Staff sign in at a separate door and the answer never says whether an email is staff. [planned: chat 10]
6. The 30 second resend cooldown and the rate limits apply to an email address whether or not it has an account, so a `429` says nothing about accounts.
7. A dead share link, one that never existed and a malformed one return the same page, byte for byte, after the same single lookup; no open is recorded. A badge code that matches nothing and one that is a different length of junk look the same, and the code is never echoed back. [pages.test.js]
   The passport page never prints or links a badge id, so revoking a link ends what it showed; `/b/:id` and `/verify` show no name for a revoked badge or one that could not be checked (E97).
8. Recruiter join with a free-mail address asks for a CAC number; it does not say whether that address is already in use.

## Known gaps, with owners
- Rate-limit counters still live in memory and reset on restart (E6, chat 2). The public pages' counters (E100) do too.
- The timing of `auth/verify` for a missing code versus a wrong code has not been measured (backlog).
