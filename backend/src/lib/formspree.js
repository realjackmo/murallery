'use strict';

/**
 * Optional forward to Formspree. Failures are logged; never throw to caller.
 */
async function forwardToFormspree(email, { fetchImpl } = {}) {
  const formId = (process.env.FORMSPREE_FORM_ID || '').trim();
  if (!formId) {
    console.warn('[formspree] FORMSPREE_FORM_ID unset — skipping forward');
    return { skipped: true, reason: 'FORMSPREE_FORM_ID unset' };
  }

  const doFetch = fetchImpl || fetch;
  const url = `https://formspree.io/f/${formId}`;
  try {
    const body = new URLSearchParams();
    body.set('email', email);
    const res = await doFetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[formspree] forward failed:', res.status, detail.slice(0, 200));
      return { skipped: false, ok: false, status: res.status };
    }
    return { skipped: false, ok: true };
  } catch (err) {
    console.error('[formspree] forward error:', err.message || err);
    return { skipped: false, ok: false, error: String(err.message || err) };
  }
}

module.exports = { forwardToFormspree };
