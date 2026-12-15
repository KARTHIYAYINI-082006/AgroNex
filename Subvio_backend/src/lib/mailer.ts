import nodemailer from 'nodemailer';
import { env } from './env';

/**
 * Email delivery. With BREVO_API_KEY set, mail goes through Brevo's HTTPS API (works on hosts such as
 * Render that block outbound SMTP ports). Without it, it falls back to SMTP (e.g. Gmail) for local use.
 */
export const emailProvider = env.email.brevoApiKey ? 'Brevo API' : env.email.user ? `SMTP (${env.email.host})` : 'not configured';

const smtp = env.email.brevoApiKey
  ? null
  : nodemailer.createTransport({
      host: env.email.host,
      port: env.email.port,
      secure: env.email.port === 465,
      auth: { user: env.email.user, pass: env.email.password },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000,
    });

async function sendWithBrevo(to: string, subject: string, html: string) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.email.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: env.email.from, to: [{ email: to }], subject, htmlContent: html }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
    throw new Error(`Brevo rejected the email (${res.status} ${detail.code ?? ''}): ${detail.message ?? res.statusText}`);
  }
}

function layout(title: string, body: string) {
  return `
  <div style="background:#FAF8FC;padding:32px 16px;font-family:Segoe UI,Arial,sans-serif;color:#30283A">
    <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #EBE5EF;border-radius:12px;overflow:hidden">
      <div style="background:#281D35;padding:20px 28px;color:#fff;font-size:20px;font-weight:700">Subvio</div>
      <div style="padding:28px">
        <h2 style="margin:0 0 16px;font-size:18px">${title}</h2>
        ${body}
      </div>
      <div style="padding:16px 28px;border-top:1px solid #EBE5EF;color:#81778B;font-size:12px">
        Subscriptions, simplified. Growth, amplified.
      </div>
    </div>
  </div>`;
}

/** Escapes user-entered text (names, plan and product names) before it is placed inside email HTML. */
export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const button = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;background:#624477;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600">${label}</a>`;

export async function sendMail(to: string, subject: string, title: string, body: string) {
  const html = layout(title, body);
  if (env.email.brevoApiKey) return sendWithBrevo(to, subject, html);
  if (!smtp || !env.email.user) throw new Error('Email is not configured (set BREVO_API_KEY or EMAIL_USER/EMAIL_PASSWORD)');
  await smtp.sendMail({ from: { name: env.email.from.name, address: env.email.from.email }, to, subject, html });
}

/** Fire-and-forget variant for non-critical notifications. */
export function sendMailSafe(to: string, subject: string, title: string, body: string) {
  sendMail(to, subject, title, body).catch((err) => console.error(`Email to ${to} failed:`, err.message));
}
