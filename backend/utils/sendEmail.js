// Email delivery through the Resend HTTPS API (port 443).
// Render's free tier blocks outbound SMTP (ports 25/465/587), so SMTP/Nodemailer cannot work there.
//
// Required env:  RESEND_API_KEY
// Optional env:  EMAIL_FROM   e.g. "ProctorAI <reports@yourdomain.com>"
//                (default "ProctorAI <onboarding@resend.dev>", which Resend only lets you
//                 send to the email address of your own Resend account - verify a domain
//                 in Resend to email other recipients)
const crypto = require('crypto');

const API_URL = process.env.RESEND_API_URL || 'https://api.resend.com/emails';
const ATTEMPT_TIMEOUT_MS = 20000;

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

/**
 * @param {{ to: string|string[], subject: string, html: string,
 *           attachments?: {filename: string, content: Buffer|string}[] }} opts
 * @returns {Promise<{ id: string }>}
 */
const sendEmail = async ({ to, subject, html, attachments = [] }) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new EmailError('Email service is not configured (RESEND_API_KEY is missing).', 503);

  const recipients = normaliseRecipients(to);
  if (recipients.length === 0) throw new EmailError('No recipient email address provided.', 400);

  const payload = JSON.stringify({
    from: process.env.EMAIL_FROM || 'ProctorAI <onboarding@resend.dev>',
    to: recipients,
    subject,
    html,
    attachments: attachments.map((a) => ({
      filename: a.filename,
      content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : a.content,
    })),
  });

  // The same key is reused on retry, so a retry after a timeout cannot send the email twice.
  const idempotencyKey = crypto.randomUUID();
  let lastError;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: payload,
        signal: controller.signal,
      });

      const text = await res.text();
      let data = {};
      try { data = JSON.parse(text); } catch { /* non-JSON body */ }

      if (res.ok) return { id: data.id };

      const providerMessage = String(data.message || `HTTP ${res.status}`).slice(0, 300);
      if (res.status >= 500) {
        lastError = new EmailError('The email provider is temporarily unavailable.', 502);
        await sleep(700);
        continue; // retry once
      }
      if (res.status === 429) throw new EmailError('Email rate limit reached. Please try again shortly.', 429);
      throw new EmailError(`Email provider rejected the request: ${providerMessage}`, 502);
    } catch (err) {
      if (err instanceof EmailError && err !== lastError) throw err;
      if (err.name === 'AbortError') {
        lastError = new EmailError('The email provider did not respond in time.', 504);
      } else if (!(err instanceof EmailError)) {
        lastError = new EmailError('Could not reach the email provider.', 502);
      }
      if (attempt === 0) await sleep(700);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new EmailError('Email could not be sent.', 502);
};

module.exports = sendEmail;
module.exports.EmailError = EmailError;
