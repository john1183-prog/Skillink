# Incident plan (skeleton)

Decided in chat 1 (3 Dec 2026). A skeleton to fill in and rehearse once before the pilot (chat 13). Items marked **TODO** need a decision or a detail from the builder.

## Who decides
The builder decides and acts. **TODO** name one backup person who can reach the server and the provider accounts if the builder cannot.

## Levels
- **S1** Personal data seen by someone who should not have it, a signing key lost or exposed, or badges issued that should not exist.
- **S2** The service is down, sign-in does not work, or exams cannot be taken.
- **S3** A bug with no data exposure and a workaround.

## First hour (S1 and S2)
1. Write down the time you learned of it, and how. Keep a running log in one file.
2. Contain before you investigate (below).
3. Save evidence: the latest backup id, the audit log export, the reverse-proxy access log for the window.
4. Decide the level. Tell the backup person.

## Containment by case
- **Signing key exposed:** (1) `node scripts/key-compromised.js` lists the keys; run it again with the key id and `--yes`. From that moment nothing the key signed verifies, so badges show as "could not be checked". (2) Make a new key with `node scripts/make-signing-key.js`, put it in `SKILLINK_SIGNING_KEY` and restart. At start the server signs every unended badge again with the new key; ids, links and dates stay the same, and withdrawn badges stay withdrawn. (3) Tell holders: share links and short badge codes work as before, but a long signed code copied out earlier no longer verifies. This assumes only the key leaked; if the database may have been changed too, restore a clean backup first.
- **Server secret (session signing) exposed:** rotate `SERVER_SECRET`, delete all sessions, and ask everyone to sign in again.
- **Database or backup read by someone else:** take the server off the network, rotate every secret, restore from a clean backup to a new server, and treat every email and password hash as exposed. Passwords are scrypt hashes; still ask password users to set a new one.
- **A staff account misused:** disable it, read the audit log for that actor, revoke what it approved, and re-review the questions and employers it touched.
- **Mail provider key exposed:** rotate the key at the provider and check the sent log for messages we did not send.
- **A recruiter harvesting people:** suspend the employer with a reason, read `employer_views` for the window, and tell affected candidates what was visible (only the badges they chose to show).

## Telling people
- **Candidates and recruiters affected:** one plain email: what happened, what data, what we did, what to do. Templates: `incident-messages.md` (draft, not read by a lawyer).
- **The regulator:** the Nigeria Data Protection Act 2023 sets a short clock (72 hours) for telling the Commission about a breach likely to put people at risk. Confirm the exact duty with the lawyer before the pilot. **TODO** lawyer\u2019s name and contact.
- **Where status is posted:** **TODO** one public page that does not depend on the main server.

## After
Within five working days write what happened, why, what changed, and add each follow-up to the backlog (section 15 of the design lock). Add a failing test for any bug that caused it.

## Planned key change
Make a new key, put it in `SKILLINK_SIGNING_KEY` and restart. The old key is retired automatically and its badges keep verifying. Do not use the compromised-key script for this.

## Rehearsal
Once before the pilot: pretend the signing key leaked, follow this page, and time each step. Record the result in the design lock (section 16).
