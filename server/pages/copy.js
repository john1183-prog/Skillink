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
