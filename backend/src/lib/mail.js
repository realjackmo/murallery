'use strict';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function backendBaseUrl() {
  const raw = (process.env.BASE_URL || 'http://localhost:3000').trim();
  return raw.replace(/\/+$/, '') || 'http://localhost:3000';
}

function unsubscribeUrlForToken(token) {
  if (!token) return '';
  return `${backendBaseUrl()}/unsubscribe?token=${encodeURIComponent(token)}`;
}

function mailFrom() {
  const raw = (process.env.MAIL_FROM || '').trim();
  return raw || 'Murallery <hello@murallery.com>';
}

function adminNotifyEmail() {
  const raw = (process.env.ADMIN_EMAIL || '').trim();
  return raw || null;
}

function siteUrl() {
  return (process.env.SITE_URL || 'https://murallery.com').replace(/\/+$/, '');
}

/**
 * Send via Resend HTTP API. No SDK dependency.
 * When RESEND_API_KEY is unset, logs and returns { skipped: true }.
 */
async function sendResendEmail({ to, subject, html, text, headers, fetchImpl }) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    console.warn('[mail] RESEND_API_KEY unset — skipping send:', subject, '→', to);
    return { skipped: true };
  }

  const doFetch = fetchImpl || fetch;
  const body = {
    from: mailFrom(),
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
    text,
  };
  if (headers && typeof headers === 'object') {
    body.headers = headers;
  }

  const res = await doFetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`Resend ${res.status}: ${detail.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  const json = await res.json().catch(() => ({}));
  return { skipped: false, id: json.id || null };
}

function buildSubscriberConfirmation({ email, unsubscribeToken }) {
  const home = siteUrl();
  const unsub = unsubscribeUrlForToken(unsubscribeToken);
  const safeEmail = escapeHtml(email);
  const subject = 'Thank you for joining the Murallery waitlist';
  const text = [
    'Thank you for joining the Murallery waitlist.',
    '',
    'The city is the gallery — we will email you when the map goes live.',
    '',
    `Visit: ${home}`,
    unsub ? `Unsubscribe: ${unsub}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F5F2EC;color:#16161A;font-family:Inter,system-ui,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F2EC;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:520px;background:#fff;border:2px solid #16161A;padding:28px 24px;">
        <tr><td>
          <p style="margin:0 0 8px;font-size:13px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#FF8EC2;">Murallery</p>
          <h1 style="margin:0 0 12px;font-family:Unbounded,Inter,sans-serif;font-size:24px;line-height:1.2;">Thank you</h1>
          <p style="margin:0 0 16px;font-size:16px;line-height:1.5;">Thanks for joining with <strong>${safeEmail}</strong>. We will tell you when Murallery — a map of murals and graffiti — goes live.</p>
          <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#5A5650;">The city is the gallery.</p>
          <p style="margin:0;"><a href="${escapeHtml(home)}" style="display:inline-block;background:#16161A;color:#FF8EC2;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:999px;">Visit murallery.com</a></p>
          ${
            unsub
              ? `<p style="margin:28px 0 0;font-size:12px;line-height:1.4;color:#5A5650;">Prefer not to hear from us? <a href="${escapeHtml(unsub)}" style="color:#16161A;">Unsubscribe</a>.</p>`
              : ''
          }
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const headers = unsub
    ? {
        'List-Unsubscribe': `<${unsub}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      }
    : undefined;

  return { subject, html, text, headers };
}

function buildAdminNotification({ email, utm }) {
  const home = siteUrl();
  const safeEmail = escapeHtml(email);
  const subject = `New waitlist signup: ${email}`;
  const utmLines = [];
  if (utm) {
    if (utm.utm_source) utmLines.push(`utm_source: ${utm.utm_source}`);
    if (utm.utm_medium) utmLines.push(`utm_medium: ${utm.utm_medium}`);
    if (utm.utm_campaign) utmLines.push(`utm_campaign: ${utm.utm_campaign}`);
    if (utm.referrer) utmLines.push(`referrer: ${utm.referrer}`);
  }
  const text = [
    'New Murallery waitlist signup.',
    '',
    `Email: ${email}`,
    ...utmLines,
    '',
    `Admin: ${home}/admin/waitlist`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="font-family:Inter,system-ui,sans-serif;color:#16161A;line-height:1.5;">
  <p>New waitlist signup</p>
  <p><strong>${safeEmail}</strong></p>
  ${
    utmLines.length
      ? `<pre style="background:#F5F2EC;padding:12px;font-size:13px;">${escapeHtml(utmLines.join('\n'))}</pre>`
      : ''
  }
  <p><a href="${escapeHtml(home)}/admin/waitlist">Open waitlist admin</a></p>
</body>
</html>`;

  return { subject, html, text };
}

/**
 * Send thank-you to subscriber; optionally notify ADMIN_EMAIL.
 * Never throws for missing API key; logs Resend failures and continues.
 */
async function sendWaitlistEmails({
  email,
  unsubscribeToken,
  utm,
  alreadyExists,
  notifyOwner = true,
  fetchImpl,
}) {
  const results = { confirmation: null, notification: null };

  if (!alreadyExists) {
    try {
      const msg = buildSubscriberConfirmation({ email, unsubscribeToken });
      results.confirmation = await sendResendEmail({
        to: email,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        headers: msg.headers,
        fetchImpl,
      });
    } catch (err) {
      console.error('[mail] thank-you failed:', err.message || err);
      results.confirmation = { error: String(err.message || err) };
    }
  }

  if (notifyOwner && !alreadyExists) {
    const notifyTo = adminNotifyEmail();
    if (notifyTo) {
      try {
        const msg = buildAdminNotification({ email, utm });
        results.notification = await sendResendEmail({
          to: notifyTo,
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          fetchImpl,
        });
      } catch (err) {
        console.error('[mail] admin notification failed:', err.message || err);
        results.notification = { error: String(err.message || err) };
      }
    } else {
      results.notification = { skipped: true, reason: 'ADMIN_EMAIL unset' };
    }
  }

  return results;
}

module.exports = {
  sendResendEmail,
  sendWaitlistEmails,
  buildSubscriberConfirmation,
  buildAdminNotification,
  mailFrom,
  unsubscribeUrlForToken,
  backendBaseUrl,
  RESEND_ENDPOINT,
};
