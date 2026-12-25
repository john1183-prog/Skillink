// The words of the two information pages. Plain, and true to the rulings: every badge is an online quiz, not supervised, and says so.
export const HOW = {
  title: 'How verification works',
  description: 'How Skillink signs a badge, and what the public pages check each time they are opened.',
  body: `<main class="card"><h1>How verification works</h1>
<p>When someone passes a Skillink exam, our server makes a short record of the skill, how it was proven and the dates, and signs it with a key that only Skillink holds. The signed record is the badge.</p>
<h2>What these pages check</h2>
<ul>
<li><strong>The signature.</strong> The badge is checked against Skillink's public keys, which anyone can read at <a href="/.well-known/skillink-keys.json">/.well-known/skillink-keys.json</a>.</li>
<li><strong>The dates.</strong> A badge counts for one year from the day it was issued.</li>
<li><strong>Withdrawals.</strong> Skillink keeps a signed list of the badges it has withdrawn at <a href="/status/badges.json">/status/badges.json</a>. A badge on it shows as Revoked. A badge replaced by a newer one for the same skill shows as Replaced.</li>
<li><strong>When it cannot be checked.</strong> If the signature does not match, or the list cannot be read, the badge shows as Could not be checked. We never guess.</li>
</ul>
<h2>Check it yourself</h2>
<p>A badge is a standard signed token (a JWS using EdDSA). With the public keys and the list of withdrawn badges, any tool that checks such tokens can verify it without asking us. You can also paste a badge code on the <a href="/verify">Check a badge</a> page.</p>
<h2>What is on the page</h2>
<p>The signed record holds no name and no email address. These pages add the person's name from our records, and only for a link or a code they chose to share. What a page shows is read again each time it is opened, so a withdrawn badge stops counting at once.</p>
<p><a href="/verify/limits">Read the honest limits</a></p></main>`,
};

export const LIMITS = {
  title: 'Honest limits',
  description: 'What a Skillink badge does and does not tell you.',
  body: `<main class="card"><h1>Honest limits</h1>
<p>A Skillink badge says what a person scored on an exam on the day. It does not say more than that.</p>
<h2>Online quiz, not supervised</h2>
<p>Nobody watches the person take the exam. We cannot see whether someone helped them or whether they looked up answers. The badge shows what they achieved when they sat it, not who sat at the keyboard. Every badge says this.</p>
<h2>Email verified</h2>
<p>Email verified means the person had access to that email address. It does not prove who they are. School email verified means they had access to an address from their school.</p>
<h2>Not a degree</h2>
<p>A badge is not a degree, a licence or a certificate from a school.</p>
<h2>What we do about it</h2>
<p>Questions are reviewed before they are used. Skillink can withdraw a badge if it finds that answers were shared, and a withdrawn badge shows as Revoked on every page. Use a badge as one piece of evidence, together with an interview or a practical task.</p>
<p><a href="/verify/how">How verification works</a></p></main>`,
};

// ---- Privacy and Terms (chat 10, E114) ---------------------------------------------------------------------------------------
// Written from docs/security/personal-data.md, so each line says what the app really does. They are drafts until the lawyer (P2)
// has read them: while REVIEWED_BY_LAWYER is false both pages say so at the top. The launch gate (chat 13) flips it, and
// test/trust-pages.test.js fails if the flag and the notice ever disagree.
export const CONTACT_EMAIL = 'skillink01@gmail.com';
export const REVIEWED_BY_LAWYER = false;
// Until the lawyer has read them the pages are not served at all (E114, decided 15 Dec 2026): /privacy and /terms answer 404 and no screen links
// to them. SHOW_LEGAL_DRAFTS=1 turns them on for a preview or a browser check; production never sets it. The launch gate flips REVIEWED_BY_LAWYER.
export const legalPagesVisible = (env = process.env) => REVIEWED_BY_LAWYER || env.SHOW_LEGAL_DRAFTS === '1';
const DRAFT = REVIEWED_BY_LAWYER ? '' : '<p class="draft"><strong>Draft.</strong> A lawyer has not yet reviewed this page. It describes what Skillink does today, and it will be checked against the Nigeria Data Protection Act 2023 before the public launch.</p>';
const mail = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;

export const PRIVACY = {
  title: 'Privacy',
  description: 'What personal data Skillink keeps, why, who can see it, how long it is kept, and how to download or delete it.',
  body: `<main class="card"><h1>Privacy</h1>${DRAFT}
<p>Skillink holds as little about you as it can. This page lists what we keep, why, who can see it and for how long.</p>
<h2>What we keep</h2>
<ul>
<li><strong>Usage counts:</strong> how many times something happened each day, such as a practice finished, and in which kind of browser. No name, account or cookie goes with a count.</li>
<li><strong>Your account:</strong> your email address and your role. If you add them, your name, school and level. If you add a school address, that address, which nobody else is shown. If you set a password, only a scrambled form of it.</li>
<li><strong>Your practice:</strong> your practice results, so they follow you from one device to another.</li>
<li><strong>Your exams:</strong> which questions you were given, your answers, how long each took, and signals such as leaving the page or answering faster than anyone can read. Signals never change a score. A strong one can hold a result for a person to look at, and you can reply and contest.</li>
<li><strong>Your badges</strong> and the links you create to share them. We count when a link is opened, never who opened it.</li>
<li><strong>Your choices:</strong> whether recruiters can find you, which badges they may see, extra exam time, and the employers you have blocked.</li>
<li><strong>Who looked:</strong> the name of an approved employer that opened your profile, and the date. Invitations you receive.</li>
<li><strong>Reports you send</strong> about a question, a result, a listing or a recruiter.</li>
<li><strong>Recruiters:</strong> the employer name, website, what you are hiring for, your role, a company registration number if you give one, and the job listings you post.</li>
<li><strong>Devices:</strong> the browser name text of each device you are signed in on, so you can sign one out.</li>
</ul>
<p>We do not collect phone numbers, home addresses, government ids or photographs, and nothing that follows you from site to site. Our usage numbers are counts by day, event and browser family, with no account or cookie.</p>
<h2>Who can see it</h2>
<ul>
<li><strong>You.</strong></li>
<li><strong>Staff</strong>, only to do a stated job: deciding a hold, a contest or a report, or checking an employer. Every staff action is written to a log, and the staff screens never show an email address.</li>
<li><strong>Approved recruiters</strong>, only while you are findable and have not blocked them, and only your name and the badges you chose.</li>
<li><strong>Anyone with a link you shared</strong>, the badges you chose and your name.</li>
<li><strong>Our email provider</strong> (Resend), which delivers sign-in codes and invitations for us and keeps its records of those emails for 30 days in the United States, and the companies that host and back up our service.</li>
</ul>
<h2>How long we keep it</h2>
<ul>
<li>Sign-in codes: 10 minutes. Sessions: 90 days (staff 12 hours).</li>
<li>Exam attempts, answers and holds: 24 months after the result is final. An attempt that earned a badge is kept as long as the badge.</li>
<li>Badges: until 24 months after they expire. Share links: 30 days after they expire.</li>
<li>Who looked, and invitations: 12 months.</li>
<li>Reports and the staff log: 24 months. The log holds ids and reasons, never names or email addresses.</li>
<li>Server logs: 14 days. Backups: 35 days.</li>
</ul>
<h2>Your choices</h2>
<p>In <strong>Settings</strong> you can download everything we hold about you as a file, or delete your account. Deleting removes your data in one step, and your badges stop verifying. A copy can remain in a backup for up to 35 days and is never restored without being deleted again. You can contest an exam result within 14 days, set who can find you, and block an employer.</p>
<p>Questions or requests: ${mail}. <a href="/terms">Terms</a> · <a href="/verify/limits">Honest limits of a badge</a></p></main>`,
};

export const TERMS = {
  title: 'Terms',
  description: 'The rules for using Skillink, for students, recruiters and anyone who checks a badge.',
  body: `<main class="card"><h1>Terms</h1>${DRAFT}
<p>These are the rules for using Skillink. They are written to be read.</p>
<h2>Who can use it</h2>
<p>You must be 18 or older. Use your own email address, and keep your sign-in code to yourself.</p>
<h2>Taking exams</h2>
<ul>
<li>Do your own work. Do not share questions or answers, take an exam for someone else, or use someone else's account.</li>
<li>We can hold, refuse or withdraw a result or a badge if we find the rules were broken. A person decides, writes the reason, and you can reply and contest within 14 days.</li>
<li>A badge is an online quiz result that nobody supervised. Read the <a href="/verify/limits">honest limits</a>. It is not a degree or a licence.</li>
</ul>
<h2>Recruiters</h2>
<ul>
<li>Employers are checked before they can see anyone. We may refuse or suspend an employer, and we write the reason to you.</li>
<li>Use what you see only to consider people for work. Do not ask a student for money, or copy or sell candidate details.</li>
<li>Candidates decide who can find them, and can block you at any time.</li>
</ul>
<h2>Using a badge to decide</h2>
<p>A badge is one piece of evidence. Check it on the <a href="/verify">verify page</a> and use it with an interview or a practical task.</p>
<h2>Our side</h2>
<p>We work to keep Skillink correct and available, but it is offered as it is, and we may change or stop parts of it. We may suspend an account that breaks these rules. You can delete your account at any time, as described in the <a href="/privacy">privacy page</a>.</p>
<p>Questions: ${mail}.</p></main>`,
};
