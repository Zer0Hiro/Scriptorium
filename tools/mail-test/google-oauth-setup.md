# Sign in with Google: the owner's setup and check (step 3b, acceptance check 11)

This guide registers Scriptorium with Google and then signs in to a real Gmail account through the browser. Only the owner can do it. It takes about 30 minutes.

Google's console was read on 2026-12-14. Its menus change. Where a label below does not match what you see, look for the nearest one and note the difference at the step marked **Record**.

The check also settles facts that Google's pages do not state. Write down what you see at every **Record**.

## What you make

- One Google Cloud project named `Scriptorium`.
- One OAuth client of the type **Desktop app**, in testing mode, with you as the one test user.
- A file `.env.local` in the project folder with the client ID and the client secret.

Testing mode has two limits. Only the Google accounts on the test list can sign in. Google ends each sign-in 7 days after you gave consent, and Scriptorium then asks you to sign in again.

## Before you start

- Use a Google account that you will keep. The project belongs to it.
- Build step 3b first. `npm test` must pass.
- Unlock gnome-keyring. If it is locked, Scriptorium does not keep the sign-in, and part 3 step 5 does not hold.

## Part 1: register the app with Google

1. Open <https://console.cloud.google.com/> and sign in.
2. Make the project.
   1. Open the project list at the top of the page and select **New project**. The menu path is **Menu > IAM & Admin > Create a Project**.
   2. Enter the project name `Scriptorium`.
   3. Select **Create**. Wait until the console shows the new project, then select it.
3. Set up the consent screen.
   1. Go to **Menu > Google Auth Platform > Branding**. If the console shows **Get started**, select it.
   2. Enter the app name `Scriptorium` and select your address as the user support email. Select **Next**.
   3. Under **Audience**, select **External**. Select **Next**.
   4. Enter your address as the contact address. Select **Next**.
   5. Agree to the user data policy. Select **Continue**, then **Create**.
4. Check the audience.
   1. Go to **Google Auth Platform > Audience**.
   2. The publishing status must say **Testing**. Do not select **Publish app**.
   3. Under **Test users**, select **Add users**. Enter the Gmail address that you will sign in with. Select **Save**.
5. Add the scopes.
   1. Go to **Google Auth Platform > Data Access**. Select **Add or remove scopes**.
   2. In the list, tick `openid` and `.../auth/userinfo.email`.
   3. In **Manually add scopes**, paste `https://mail.google.com/` and select **Add to table**.
   4. Select **Update**, then **Save**.

   The console lists `https://mail.google.com/` under restricted scopes. That is expected.

   **Record:** whether the labels in this step match.
6. Make the client.
   1. Go to **Google Auth Platform > Clients**. Select **Create client**.
   2. For **Application type**, select **Desktop app**.
   3. Enter the name `Scriptorium desktop`.
   4. Leave **Use this client for an AI-powered agent** unticked, if the console shows it.
   5. Select **Create**.
7. Copy the client ID and the client secret from the dialog now, or select **Download JSON**. Google shows the secret once. After you close the dialog, the console shows only its last characters, and you must make a new secret to see one again.

Do not enable the Gmail API. IMAP is not expected to need it. Part 3 step 3 says what to do if it does.

## Part 2: give Scriptorium the client

1. Make the file `.env.local` in the project folder with these two lines and your two values.

   ```
   SCRIPTORIUM_GOOGLE_CLIENT_ID=1234567890-abcdefg.apps.googleusercontent.com
   SCRIPTORIUM_GOOGLE_CLIENT_SECRET=GOCSPX-your-secret
   ```

2. Check that git does not see the file.

   ```
   cd Scriptorium   # the project folder
   git status --short .env.local
   ```

   The command must print nothing. `.gitignore` already names the file.

## Part 3: the check

Run the app with your normal profile. Do not set `SCRIPTORIUM_USER_DATA` or `SCRIPTORIUM_OAUTH_MOCK`.

1. Start the app and write your Gmail address on the sheet.

   ```
   cd Scriptorium   # the project folder
   npm run dev
   ```

   Expect "Gmail signs in through your browser.", the line about testing mode, and **Sign in with Google** before **Use an app password instead**.

2. Press Enter. Your browser opens on Google.
   1. Choose the account that is on the test list.
   2. Google says that it has not verified this app. Select **Continue**. If you see **Advanced** first, select it and then **Go to Scriptorium (unsafe)**.
   3. Google lists what Scriptorium asks for. Tick the Gmail permission if it has a box, then select **Continue**.
   4. The browser shows "Scriptorium has your sign-in. You can close this tab and go back to the desk."

   **Record:** the exact words and buttons on Google's two pages. The sheet's text for testing mode quotes them from memory.

   **Record:** whether the sign-in worked on the first try. If Google shows `redirect_uri_mismatch`, a Desktop client does not accept any loopback port, and the spec must change.

3. Go back to the desk. Expect the bell, "Signed in as {your address}.", and the newest 30 letters.

   If the sheet says "Google accepted the sign-in, but its mail server refused it.":
   1. In the console, go to **Menu > APIs & Services > Library**, search for `Gmail API`, and select **Enable**.
   2. Sign in again.

   **Record:** whether you needed the Gmail API.

4. Open a letter. Open an unread letter, then look at Gmail on the web: the letter is read there.
5. Quit and start again. Expect no sheet and no browser, and the inbox loads.
6. Look at the account file.

   ```
   cat ~/.config/Scriptorium/accounts.json
   ```

   Expect `"oauth": "google"` and a `secret` that is not readable text. No line starts with `ya29.` or `1//`, which is how Google's tokens begin.

7. Test a refusal. Remove the account (step 10), write the address again, and at Google select **Cancel**. Expect "The sign-in was cancelled at Google. Nothing has changed." Then sign in again.
8. Test an account that is not on the list, if you have a second Google account. Start a sign-in and choose that account in the browser. Google says that access is blocked. In Scriptorium, select **Stop**.

   **Record:** Google's words on that page, and whether the browser was sent back to Scriptorium.

9. Test that Scriptorium can lose its access.
   1. Open <https://myaccount.google.com/connections>, select Scriptorium, and delete its access.
   2. In Scriptorium, press F5. Google's servers can take up to an hour to refuse a token that is already issued. If the letters still load, quit, start again, and press F5.
   3. Expect "Google no longer accepts Scriptorium's sign-in for {address}. Sign in again." with the sentence about 7 days, and "Letters: sign in again" on the letters.
   4. Sign in again from the sheet.
10. Remove the account in Scriptorium: the address at the bottom right, **Remove this account**, twice. Expect "Removed {address}. Google has withdrawn Scriptorium's access." Then check <https://myaccount.google.com/connections>: Scriptorium is not in the list.
11. A week later, if you stayed signed in: start the app on day 8. Expect the same sentence as in step 9.

    **Record:** the day and hour the sign-in stopped working, counted from the consent in step 2.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| The sheet shows only the app password | Scriptorium did not find the client ID | Check the two names in `.env.local` and that the file is in the project folder. Start the app again. |
| "Scriptorium's registration with Google is not set up correctly." | Google refused the client ID or the secret | Read the small text under the sentence. Copy the two values again. If the secret is lost, make a new one under **Clients**. |
| Google shows "Access blocked" and Error 403 | The account is not a test user | Add it under **Audience > Test users**. |
| Google shows `redirect_uri_mismatch` | The client is not of the type **Desktop app**, or Google no longer accepts any loopback port for one | Check the type under **Clients** first. If the type is right, stop and record it: the spec must change. |
| "Nobody finished the sign-in in the browser." | 10 minutes passed | Start again. |
| "Scriptorium could not open your browser." | The system has no default browser set | Set one with `xdg-settings set default-web-browser`, then start again. |

## When you are done

Send the notes from every **Record** to whoever maintains `CLAUDE.md`. Each one replaces a "not confirmed" line in "Step 3b spec".
