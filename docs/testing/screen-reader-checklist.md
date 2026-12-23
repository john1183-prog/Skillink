# Screen-reader test checklist

Use a test account and test recruiter account. Do not record a person's name, email address, invitation message, badge code or share link in this document. Test with a current build and a real phone; a browser preview is not a substitute for TalkBack or VoiceOver.

## Before you start

### Android: TalkBack

1. Open **Settings**.
2. Open **Accessibility**, then **TalkBack**.
3. Turn TalkBack on and confirm the prompt.
4. To turn it off, return to **Settings → Accessibility → TalkBack** and switch it off.

### iPhone: VoiceOver

1. Open **Settings**.
2. Open **Accessibility**, then **VoiceOver**.
3. Turn VoiceOver on.
4. To turn it off, return to **Settings → Accessibility → VoiceOver** and switch it off.

Menu names and their locations differ between phone versions and manufacturers.

**Turning it off while it is on:** tap a control once to select it, then double-tap to use it. Scroll with the two-finger (TalkBack) or three-finger (VoiceOver) swipe below. If an accessibility shortcut is set up (often both volume keys on Android, or three clicks of the side button on iPhone), that is quicker.

### Gestures to use

| Action | TalkBack (Android) | VoiceOver (iPhone) |
|---|---|---|
| Move to the next item | Swipe right | Swipe right |
| Move to the previous item | Swipe left | Swipe left |
| Activate the focused item | Double-tap anywhere | Double-tap anywhere |
| Scroll the page | Swipe up or down with two fingers | Swipe up or down with three fingers |

Listen to the item name and its role (for example, heading, button, checkbox or text field). Check that the selected or pressed state is spoken where one applies. Do not rely on colour alone.

## Test tasks

For every task, follow the numbered steps using only the screen reader. Mark one result. If it fails, record the screen and what was heard or what was missing in the table below. Do not record personal details.

### 1. Sign in with a code

1. Open **Sign in**. Move to **Create an account** and activate it.
2. On **Create your account**, move to the **Email** field, enter a test address, then activate **Send code**.
3. On **Check your email**, move to the field named **6-digit code**. Enter or paste the six digits. Verification starts automatically when the sixth digit is entered.
4. If **Add a password?** appears, choose **Skip for now** for this test.

**Should hear:** the **Sign in** and **Create your account** headings, the **Email** field, **Send code**, the **Check your email** heading, and the **6-digit code** field. The code field should be reachable and identifiable without relying on its placeholder.

- [ ] Pass
- [ ] Fail

### 2. Practise one question

1. If **Home** offers **Try one question**, activate it. If you already have a career, open a skill from **Your roadmap**, then activate **Start practising** or **Practise**.
2. Listen to the question, then move through the answer buttons and choose one.
3. Listen to the feedback, then activate **Next** if it appears. On the last question, activate **See how you did**.

**Should hear:** the question text, each answer's own text, and the feedback words **Right answer** or **Your pick**, followed by the explanation. The result screen should announce its heading, **You got [number] of [number]**.

- [ ] Pass
- [ ] Fail

### 3. Start and finish a badge exam

1. Open a skill that is eligible for an exam and activate its exam entry.
2. On **Badge exam**, move to **Start the exam** and activate it.
3. Answer the questions. Check that **Question [number] of [total]** and the question text are understandable as you move between questions.
4. Activate **Review and submit**. Review the answered and unanswered question entries.
5. Activate **Submit exam** and wait for the result screen.

**Should hear:** the **Badge exam** heading, **Start the exam**, the question number and question text, the **Time left** label, **Review and submit**, the **Review** heading, **Submit exam**, then the **Exam result** heading and the result (for example, **You passed**, **Not yet**, or **A person is checking your exam**).

- [ ] Pass
- [ ] Fail

### 4. Open the passport and make a share link

1. Open **Passport**.
2. Activate **Share**.
3. On **Share your passport**, move through **Choose badges** and select the test badge or badges. Confirm each checkbox announces its skill name and checked state.
4. Move to **How long should the link work?**, choose an expiry, then activate **Create link**.

**Should hear:** the **Passport** and **Share your passport** headings, **Choose badges**, each badge's label and checked state, **How long should the link work?**, **Create link**, and the success message **Your link is ready**. The **Your link** field and **Copy link** action should have clear names.

- [ ] Pass
- [ ] Fail

### 5. Turn visibility on

1. Return to **Passport** and activate **Who can find me**.
2. Move to **Let approved employers find me** and turn the checkbox on.
3. If there is a current badge, choose which badges approved employers may see. Listen for each skill name and checked state.
4. Activate **Save**.

**Should hear:** the **Who can find me** heading, the checkbox name and checked state, the **Badges they can see** heading, the badge labels and checked states, **Save**, then **Saved. Approved employers can now find you.**

After the test, turn visibility off and save again if the test account should no longer be discoverable.

- [ ] Pass
- [ ] Fail

### 6. Answer an invitation

1. Open **Invitations** on a test student account that has a test invitation.
2. Listen to the invitation heading and move to **Say no**.
3. Activate **Say no** and listen for the result.
4. If separately checking the block confirmation, activate **Block this employer**, then inspect the confirmation action **Yes, block them** and the cancel action **Keep**. Use only a test employer.

**Should hear:** the **Invitations** heading, the invitation's role, **Say no**, and then **You said no.** If blocking is tested, the final message should be **You blocked this employer. They cannot find you or write to you again.**

**Current screen limitation:** the invitation screen offers **Say no** and **Block this employer**; it does not show an accept button. Do not record an acceptance test as passed or invent an acceptance action.

- [ ] Pass
- [ ] Fail

### 7. As a recruiter, find a person, shortlist and invite

1. Sign in with an approved test recruiter account and open **Find people**.
2. Listen to the search filters and results. The first search starts when the screen opens. If **Show more people** appears, activate it and check that the new result count is announced and focus moves to the first new person.
3. Open a test profile. Activate **Add to shortlist** and listen for **Added to shortlist.** Activate **Remove from shortlist** and listen for **Removed from shortlist.**
4. Activate **Invite this person**. Move through **Role you are offering**, **A short message (optional)**, and **Where they can reply: an email address, or a web address starting with https://**.
5. Complete the fields with test-only details and activate **Send invitation**.

**Should hear:** the **Find people** heading, **Search**, the result count or empty-result message, **Show more people** when present, the profile heading, shortlist success messages, **Invite this person**, each form field's label, **Send invitation**, and **Invitation sent. They can answer you at the address you gave, or say no in Skillink.**

- [ ] Pass
- [ ] Fail

## Test record

Record one row per phone and test session. Describe the problem without names, email addresses, invitation text, badge codes or share links.

| Phone model | OS version | Screen reader and version | Date (YYYY-MM-DD) | Task number | Pass / fail | What went wrong (no personal details) |
|---|---|---|---|---|---|---|
| | | | | | | |
| | | | | | | |
| | | | | | | |
| | | | | | | |
