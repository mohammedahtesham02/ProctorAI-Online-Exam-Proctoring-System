// Email delivery over HTTPS (port 443). Render's free tier blocks outbound SMTP
// (ports 25/465/587), so SMTP/Nodemailer cannot work there.
//
// Two providers are supported; choose with EMAIL_PROVIDER (default "brevo"):
//
//   brevo   BREVO_API_KEY  + EMAIL_FROM   (free: 300 emails/day; verify ONE sender address in
//                                          Brevo - no domain needed)
//   resend  RESEND_API_KEY + EMAIL_FROM   (needs a verified domain to email other people;
//                                          the sandbox sender only emails your own account)
//
//   EMAIL_FROM          "ProctorAI <you@example.com>" - REQUIRED for Brevo, and it MUST be a sender you
//                       have verified in Brevo (Senders, Domains & Dedicated IPs -> Senders).
//                       (Resend falls back to its sandbox sender if EMAIL_FROM is unset.)
//
// Retries: Resend supports an Idempotency-Key, so it is retried once on a 5xx or timeout without
// any risk of a duplicate. Brevo has no such protection and a failed-looking request may still have
// been accepted, so Brevo requests are NEVER retried automatically.
//   EMAIL_REDIRECT_TO   TESTING ONLY. Delivers every email to this address instead of the real
//                       recipients and lists the intended recipients at the top of the message.
const crypto = require('crypto');

const ATTEMPT_TIMEOUT_MS = parseInt(process.env.EMAIL_TIMEOUT_MS, 10) || 20000;
const PROVIDER = () => (process.env.EMAIL_PROVIDER || 'brevo').toLowerCase();

class EmailError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'EmailError';
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const normaliseRecipients = (to) =>
  (Array.isArray(to) ? to : String(to || '').split(','))
    .map((e) => String(e).trim())
    .filter(Boolean);

// "Name <a@b.com>" or "a@b.com" -> { name, email }
const parseFrom = (from) => {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/.exec(from || '');
  return m ? { name: (m[1] || '').trim() || 'ProctorAI', email: m[2].trim() } : { name: 'ProctorAI', email: String(from || '').trim() };
};

// ---------------------------------------------------------------- providers
// Each builds a request and interprets the response. `retryable(status)` says whether the
// provider can safely be retried after a 5xx.
const providers = {
  resend: {
    configured: () => !!process.env.RESEND_API_KEY,
    missing: 'Email service is not configured (RESEND_API_KEY is missing).',
    url: () => process.env.RESEND_API_URL || 'https://api.resend.com/emails',
    request: ({ recipients, subject, html, attachments, idempotencyKey }) => ({
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey, // makes a retry after a timeout safe
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'ProctorAI <onboarding@resend.dev>',
        to: recipients,
        subject,
        html,
        attachments: attachments.map((a) => ({ filename: a.filename, content: a.content })),
      }),
    }),
    id: (data) => data.id,
    maxAttempts: 2, // safe: the Idempotency-Key makes a retry harmless
    senderProblem: () => null, // falls back to Resend's sandbox sender
    explain: (status, message) => {
      if (status === 403 && /verify a domain|testing emails/i.test(message)) {
        return 'Resend is in test mode: it can only email the owner of the Resend account. Verify a domain in Resend, or switch EMAIL_PROVIDER to brevo.';
      }
      return `Email provider rejected the request: ${message}`;
    },
  },

  brevo: {
    configured: () => !!process.env.BREVO_API_KEY,
    missing: 'Email service is not configured (BREVO_API_KEY is missing).',
    url: () => process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
    request: ({ recipients, subject, html, attachments }) => ({
      headers: {
        'api-key': process.env.BREVO_API_KEY,
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: parseFrom(process.env.EMAIL_FROM),
        to: recipients.map((email) => ({ email })),
        subject,
        htmlContent: html,
        attachment: attachments.map((a) => ({ name: a.filename, content: a.content })),
      }),
    }),
    id: (data) => data.messageId,
    maxAttempts: 1, // no idempotency key: a retry could send the email twice
    senderProblem: () => {
      const raw = (process.env.EMAIL_FROM || '').trim();
      if (!raw) {
        return 'Email sender is not configured (EMAIL_FROM is missing). Set it to an address verified in Brevo, e.g. ProctorAI <you@gmail.com>.';
      }
      const { email } = parseFrom(raw);
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
        return 'EMAIL_FROM is not a valid email address. Use the form ProctorAI <you@gmail.com>.';
      }
      if (/@example\.(com|org|net)$/i.test(email)) {
        return 'EMAIL_FROM still contains the placeholder address. Set it to the sender you verified in Brevo.';
      }
      return null;
    },
    explain: (status, message) => {
      if (/unrecognised ip|unrecognized ip|authorised ip|authorized ip/i.test(message)) {
        return 'Brevo blocked this server\'s IP address. In Brevo go to Security -> Authorised IPs and deactivate the IP restriction (Render has changing IPs).';
      }
      if (status === 401) return 'Brevo rejected the API key (check BREVO_API_KEY).';
      if (/sender/i.test(message) && /(valid|verif|not)/i.test(message)) {
        return 'The EMAIL_FROM sender is not verified in Brevo. Add and verify it under Senders, Domains & Dedicated IPs -> Senders.';
      }
      return `Email provider rejected the request: ${message}`;
    },
  },
};

/**
 * @param {{ to: string|string[], subject: string, html: string,
 *           attachments?: {filename: string, content: Buffer|string}[] }} opts
 * @returns {Promise<{ id: string }>}
 */
const sendEmail = async ({ to, subject, html, attachments = [] }) => {
  const provider = providers[PROVIDER()];
  if (!provider) throw new EmailError(`Unknown EMAIL_PROVIDER "${process.env.EMAIL_PROVIDER}" (use brevo or resend).`, 503);
  if (!provider.configured()) throw new EmailError(provider.missing, 503);
  const senderProblem = provider.senderProblem();
  if (senderProblem) throw new EmailError(senderProblem, 503);

  let recipients = normaliseRecipients(to);
  if (recipients.length === 0) throw new EmailError('No recipient email address provided.', 400);

  // Testing switch: deliver everything to one address and say who it was meant for.
  const redirect = (process.env.EMAIL_REDIRECT_TO || '').trim();
  if (redirect) {
    const intended = recipients.join(', ').replace(/[<>&"]/g, '');
    html = `<p style="padding:8px;background:#fff3cd;border:1px solid #e0c36a;font-size:13px">
      <strong>TEST MODE</strong> - this email was redirected to you. Intended recipient(s): ${intended}</p>${html}`;
    subject = `[TEST] ${subject}`;
    recipients = [redirect];
  }

  const files = attachments.map((a) => ({
    filename: a.filename,
    content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : a.content,
  }));
  const req = provider.request({ recipients, subject, html, attachments: files, idempotencyKey: crypto.randomUUID() });
  let lastError;

  for (let attempt = 0; attempt < provider.maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(provider.url(), { method: 'POST', headers: req.headers, body: req.body, signal: controller.signal });
      const text = await res.text();
      let data = {};
      try { data = JSON.parse(text); } catch { /* non-JSON body */ }

      if (res.ok) return { id: provider.id(data) };

      const message = String(data.message || `HTTP ${res.status}`).slice(0, 300);
      if (res.status >= 500) {
        // A 5xx does not prove the message was NOT accepted, so only retry where that is harmless.
        lastError = new EmailError(
          provider.maxAttempts > 1
            ? 'The email provider is temporarily unavailable.'
            : 'The email provider returned a server error. The email may or may not have been sent - check the recipient\'s inbox before trying again.',
          502
        );
        if (attempt + 1 < provider.maxAttempts) { await sleep(700); continue; }
        break;
      }
      if (res.status === 429) throw new EmailError('Email rate limit reached. Please try again shortly.', 429);
      throw new EmailError(provider.explain(res.status, message), 502);
    } catch (err) {
      if (err instanceof EmailError && err !== lastError) throw err;
      const ambiguous = provider.maxAttempts === 1 ? ' The email may or may not have been sent - check the recipient\'s inbox before trying again.' : '';
      if (err.name === 'AbortError') lastError = new EmailError('The email provider did not respond in time.' + ambiguous, 504);
      else if (!(err instanceof EmailError)) lastError = new EmailError('Could not reach the email provider.' + ambiguous, 502);
      if (attempt + 1 >= provider.maxAttempts) break;
      await sleep(700);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new EmailError('Email could not be sent.', 502);
};

module.exports = sendEmail;
module.exports.EmailError = EmailError;
