import { database } from './database.js';
import { newId } from './lib.js';

/**
 * Outbound notifications. Email uses Resend (RESEND_API_KEY, EMAIL_FROM); SMS uses Africa's
 * Talking (AT_USERNAME, AT_API_KEY, AT_SENDER_ID). When a channel is not configured the message
 * is recorded as "queued" so the school can still copy and share the link manually.
 */

export type DeliveryState = 'sent' | 'queued' | 'failed' | 'skipped';
export interface Delivery {
  email: DeliveryState;
  sms: DeliveryState;
}

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
export const smsConfigured = () => Boolean(process.env.AT_USERNAME && process.env.AT_API_KEY);

/** Normalises phone numbers to E.164. Kenyan local formats (07…, 01…, 7…) become +254…. */
export function normalizePhone(input?: string | null): string | null {
  if (!input) return null;
  let digits = String(input).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^0[17]\d{8}$/.test(digits)) digits = `254${digits.slice(1)}`;
  else if (/^[17]\d{8}$/.test(digits)) digits = `254${digits}`;
  if (!/^\d{9,15}$/.test(digits)) return null;
  return `+${digits}`;
}

async function sendEmail(to: string, subject: string, text: string, html: string) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text, html }),
  });
  if (!response.ok) throw new Error(`Email provider responded ${response.status}`);
}

async function sendSms(to: string, text: string) {
  const username = process.env.AT_USERNAME!;
  const endpoint =
    username === 'sandbox'
      ? 'https://api.sandbox.africastalking.com/version1/messaging'
      : 'https://api.africastalking.com/version1/messaging';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { apiKey: process.env.AT_API_KEY!, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, to, message: text, ...(process.env.AT_SENDER_ID ? { from: process.env.AT_SENDER_ID } : {}) }),
  });
  if (!response.ok) throw new Error(`SMS provider responded ${response.status}`);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A simple, branded email body with one call-to-action button. */
export function emailHtml(opts: { heading: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string; footer: string }) {
  const p = opts.paragraphs.map((t) => `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.6">${escapeHtml(t)}</p>`).join('');
  const button =
    opts.buttonUrl && opts.buttonLabel
      ? `<p style="margin:24px 0"><a href="${escapeHtml(opts.buttonUrl)}" style="background:#1c4c39;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${escapeHtml(opts.buttonLabel)}</a></p>
         <p style="margin:0 0 14px;color:#64748b;font-size:12px">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(opts.buttonUrl)}</span></p>`
      : '';
  return `<!doctype html><html><body style="margin:0;background:#f7f6f1;font-family:Segoe UI,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px">
    <div style="background:#fff;border:1px solid #e3e6df;border-radius:16px;padding:28px">
      <h1 style="margin:0 0 16px;color:#102b22;font-size:22px">${escapeHtml(opts.heading)}</h1>${p}${button}
    </div>
    <p style="color:#94a3b8;font-size:12px;text-align:center;margin-top:16px">${escapeHtml(opts.footer)}</p>
  </div></body></html>`;
}

/**
 * Sends a notification over every available channel and logs it in the school's outbox.
 * Must run with search_path set to the school's schema.
 */
export async function notify(input: {
  name: string;
  email?: string | null;
  phone?: string | null;
  subject: string;
  text: string; // plain text, also used for SMS
  html?: string;
  sms?: string; // shorter SMS override
  actor: string;
  batchId?: string;
}): Promise<Delivery> {
  const result: Delivery = { email: 'skipped', sms: 'skipped' };
  const log = async (channel: 'email' | 'sms', recipient: string, state: DeliveryState, error?: string) => {
    await database
      .query(
        `INSERT INTO message_outbox (id, channel, recipient, recipient_name, subject, body, status, batch_id, error, created_by, sent_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);`,
        [
          newId('msg'),
          channel,
          recipient,
          input.name,
          channel === 'email' ? input.subject : null,
          channel === 'sms' ? input.sms || input.text : input.text,
          state === 'sent' ? 'sent' : state === 'failed' ? 'failed' : 'queued',
          input.batchId || newId('bat'),
          error || null,
          input.actor,
          state === 'sent' ? new Date().toISOString() : null,
        ]
      )
      .catch((e) => console.error('[Notify] Could not log message', e));
  };

  if (input.email) {
    if (emailConfigured()) {
      try {
        await sendEmail(input.email, input.subject, input.text, input.html || emailHtml({ heading: input.subject, paragraphs: [input.text], footer: '' }));
        result.email = 'sent';
      } catch (error: any) {
        console.error('[Notify] Email failed', error.message);
        result.email = 'failed';
      }
    } else result.email = 'queued';
    await log('email', input.email, result.email);
  }

  const phone = normalizePhone(input.phone);
  if (phone) {
    if (smsConfigured()) {
      try {
        await sendSms(phone, input.sms || input.text);
        result.sms = 'sent';
      } catch (error: any) {
        console.error('[Notify] SMS failed', error.message);
        result.sms = 'failed';
      }
    } else result.sms = 'queued';
    await log('sms', phone, result.sms);
  }
  return result;
}
