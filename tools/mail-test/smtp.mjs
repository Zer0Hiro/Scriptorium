// A local SMTP server for the tests and for running the app by hand, on smtp-server. It signs in
// alice by password and the OAuth user by the token the mock gave out last, and behaves by the
// recipient's local part, so a test needs no switch. Its built-in certificate has expired: the
// loopback exception accepts it, and with the exception switched off it is the certificate test.
import { SMTPServer } from 'smtp-server';
import { OAUTH_USER, USER } from './users.mjs';

const OWN_INBOXES = new Set([USER.address, OAUTH_USER]);

const failure = (code, message) => Object.assign(new Error(message), { responseCode: code });
const localPart = (address) => address.slice(0, address.lastIndexOf('@')).toLowerCase();
const messageId = (raw) => /^Message-ID:\s*(\S+)/im.exec(raw.toString('latin1'))?.[1] ?? null;

/**
 * @param {{ port?: number, secure?: boolean, starttls?: boolean, filesSent?: boolean,
 *   imap?: { appendMessage: (box: string, flags: string[], date: false, raw: string) => unknown } | null }} [options]
 */
export function startSmtpServer({ port = 0, secure = true, starttls = true, filesSent = false, imap = null } = {}) {
  /** What each accepted message was, in order. */
  const messages = [];
  /** Every connection that signed in, in order, also when it sent nothing. */
  const sessions = [];
  let token = null;
  // `later` and `drop` act once for each message, so the retry of the same message goes
  const deferred = new Set();
  const dropped = new Set();

  const server = new SMTPServer({
    secure,
    disabledCommands: secure || starttls ? [] : ['STARTTLS'],
    // the server would take AUTH in the clear: a client that sends none proves it is the client refusing
    allowInsecureAuth: true,
    authMethods: ['PLAIN', 'LOGIN', 'XOAUTH2'],
    logger: false,
    banner: 'Scriptorium test SMTP',
    onAuth(auth, session, callback) {
      sessions.push({ method: auth.method, user: auth.username, secure: session.secure, ehlo: session.hostNameAppearsAs });
      if (auth.method === 'XOAUTH2') {
        if (auth.username === OAUTH_USER && token !== null && auth.accessToken === token) return callback(null, { user: auth.username });
        return callback(null, { data: { status: '401', schemes: 'bearer', scope: 'https://mail.google.com/' } });
      }
      if (auth.username === USER.username && auth.password === USER.password) return callback(null, { user: auth.username });
      return callback(failure(535, '5.7.8 Authentication credentials invalid'));
    },
    onRcptTo(address, _session, callback) {
      if (localPart(address.address) === 'nobody') return callback(failure(550, '5.1.1 No such user'));
      callback();
    },
    onData(stream, session, callback) {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => {
        const raw = Buffer.concat(chunks);
        const id = messageId(raw) ?? String(messages.length);
        const locals = session.envelope.rcptTo.map((r) => localPart(r.address));
        if (locals.includes('full')) return callback(failure(552, '5.3.4 Message too big'));
        if (locals.includes('blocked')) return callback(failure(552, '5.7.0 This message was blocked because its content presents a potential security issue'));
        if (locals.includes('limit')) return callback(failure(550, '5.4.5 Daily user sending limit exceeded'));
        if (locals.includes('later') && !deferred.has(id)) {
          deferred.add(id);
          return callback(failure(451, '4.7.0 Try again later'));
        }
        if (locals.includes('drop') && !dropped.has(id)) {
          dropped.add(id);
          for (const c of server.connections) if (c.id === session.id) c._socket.destroy();
          return;
        }
        const accept = () => {
          messages.push({
            envelope: { from: session.envelope.mailFrom.address, to: session.envelope.rcptTo.map((r) => r.address) },
            raw,
            secure: session.secure,
            ehlo: session.hostNameAppearsAs,
            auth: session.user ?? null,
          });
          for (const r of session.envelope.rcptTo) {
            if (OWN_INBOXES.has(r.address.toLowerCase())) imap?.appendMessage('INBOX', [], false, raw.toString('binary'));
          }
          if (filesSent) imap?.appendMessage('Sent', ['\\Seen'], false, raw.toString('binary'));
          callback(null, 'Message taken');
        };
        if (locals.includes('slow')) setTimeout(accept, 3000);
        else accept();
      });
    },
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({
        port: server.server.address().port,
        messages,
        sessions,
        /** The one access token the server accepts for the OAuth user from now on. */
        setToken: (next) => {
          token = next;
        },
        close: () =>
          new Promise((r) => {
            for (const c of server.connections) c._socket?.destroy();
            server.close(() => r(undefined));
          }),
      }),
    );
  });
}
