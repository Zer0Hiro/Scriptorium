# The Gmail check (step 3a, acceptance check 18)

This check signs Scriptorium in to a real Gmail account. Only the owner can run it. It takes about 15 minutes.

It also settles three facts that no test can measure without a real account. Write down what you see at the steps marked **Record**.

## Before you start

- You need a Google account that has 2-Step Verification turned on. Advanced Protection accounts cannot make app passwords.
- IMAP must be on for the account. Gmail turns it on by default. You can find the setting in Gmail on the web, under **Settings > See all settings > Forwarding and POP/IMAP**.
- Run the app with your normal profile. Do not set `SCRIPTORIUM_USER_DATA`. The account file is then written to `~/.config/Scriptorium/accounts.json`.
- Unlock gnome-keyring. If it is locked, Scriptorium does not save the password, and step 7 does not hold.

## Steps

1. Make an app password.
   1. Open <https://myaccount.google.com/apppasswords>.
   2. Name it `Scriptorium` and select **Create**.
   3. Keep the page open. You paste the 16 letters in step 4.

   **Record:** whether the link opens the app-password page directly. The link in the app was not checked before this build.

2. Start the app.

   ```
   cd Scriptorium   # the project folder
   npm run dev
   ```

   The letter of introduction lies on the desk. Write your Gmail address with the quill and press Enter.

   Expect: the sheet names Gmail, says Gmail takes an app password, and shows one password field. It does not ask for a server.

3. Type your usual Google password, not the app password. Select **Sign in**.

   Expect: "Google refused the sign-in. Gmail takes an app password here, not your usual password. Check it and try again." Google's own words appear small under it, after "The server said:".

   **Record:** Google's own words, exactly. The error table needs them.

4. Paste the app password with its spaces, then select **Sign in**.

   Expect: a bell, then "Signed in as {your address}." The pile on the mat fills, and the status line gives the number of letters and how many are unread.

5. Read three letters. Select the pile, or press Tab to reach **Letters** and press Enter. Then press **L** for the list of all letters.
   - Open a plain letter.
   - Open a newsletter.
   - Open a letter in Hebrew or Russian.

   Expect: readable text in the handwriting, and no pictures anywhere. The Hebrew letter runs right to left. The newsletter appears as its words, with link hosts in brackets.

   **Record:** whether any letter took longer than a few seconds to fill in. If a large letter stops with an error, write down the sentence. That error is the `socketTimeout` check.

6. Open an unread letter. Then open Gmail on the web.

   Expect: the letter is read in Gmail too.

7. Quit Scriptorium (close the window) and run `npm run dev` again.

   Expect: no sheet. The inbox loads by itself.

   Then check the account file:

   ```
   grep -c "YOUR-APP-PASSWORD-WITHOUT-SPACES" ~/.config/Scriptorium/accounts.json
   ```

   Expect: `0`. The file holds a `secret` field, which is the password encrypted by the keyring.

8. Remove the account. Select your address in the bottom right corner, select **Remove this account**, and select it again within 5 seconds.

   Expect: the letter of introduction comes back, and `accounts.json` lists no account.

   Then revoke the app password at <https://myaccount.google.com/apppasswords>.

## Optional: an account with IMAP switched off

If you have a second Google account, switch IMAP off for it in Gmail's settings, then repeat steps 2 to 4 with its app password.

**Record:** the sentence and Google's own words under it. The spec asks what Gmail says in this case.

## What to send back

- Steps 1 to 8: pass or fail, with the sentence shown for any failure.
- Google's words for a wrong password (step 3), and for IMAP switched off if you tried it.
- Anything slow, cut off or unreadable in step 5.
