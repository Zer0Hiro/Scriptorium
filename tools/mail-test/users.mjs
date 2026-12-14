// The test accounts, shared by the IMAP and the SMTP side.
export const USER = { address: 'alice@scriptorium.test', username: 'alice', password: 's3cret' };
/** Signs in with an access token only. Hoodiecrow keeps one set of mailboxes, so it reads alice's inbox. */
export const OAUTH_USER = 'alice@oauth.scriptorium.test';
