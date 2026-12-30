import { escapeHtml as esc } from './inputs.js';
import { timestamp } from './operations.js';

export function bookingMail({
  supabase,
  url,
  publicKey,
  preview,
  action,
  toast,
  canBook,
  session
}) {
  const modal = () => document.querySelector('#app-dialog');
  async function request(name, params) {
    const current = session();
    const { data, error } = await supabase.rpc(name, params);
    if (!current || current !== session()) throw Error('Please sign in again.');
    if (error?.code === 'PGRST202') throw Error('Booking email setup is pending in Supabase.');
    if (error) throw error;
    return data;
  }

  async function settings() {
    const status = await request('booking_sender', { command: 'status' });
    const title = 'Booking emails';
    if (status.connected) {
      preview(
        title,
        `<strong>Connected · ${esc(status.sender)}</strong>
        <p>Last check · ${timestamp(status.lastCheck)}</p>
        <p>${status.queued} queued · ${status.attention} need review</p>
        <p>Gmail checks every five minutes. Open a booking’s Details to check the email or send another copy.</p>
        <div class="ops">${action('mail-settings', 'Refresh')}${action('mail-disconnect', 'Disconnect', '', 'danger')}</div>`
      );
      return;
    }
    preview(
      title,
      `<strong>Automatic emails are off</strong>
      <p>After setup, customers with an email address receive a PDF slip for new reservations, booking changes, cancellations and payments. Test bookings and archived records are excluded.</p>
      <form class="dialog-form" id="mail-setup">
      <label class="field">Dedicated Gmail address<input name="gmail" required type="email" autocomplete="off" placeholder="Park Gmail address" value="${esc(status.sender)}"></label>
      <small>Use a private Google Apps Script owned by this account. No Gmail password is needed. ${status.preparing ? 'Generating another script expires the previous setup code.' : ''}</small>
      <div role="alert" hidden></div>
      <button class="btn btn-primary" type="submit">Prepare Gmail setup</button></form>`
    );
    const form = modal().querySelector('#mail-setup');
    form.onsubmit = async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button');
      submit.disabled = true;
      try {
        const { default: source } = await import('../gmail/worker.js?raw');
        if (!modal().open || !form.isConnected) return;
        const { sender, code } = await request('booking_sender', {
          command: 'prepare',
          gmail: form.elements.gmail.value.trim()
        });
        if (!modal().open || !form.isConnected) return;
        const config = { sender, code, url, publicKey, origin: window.location.origin };
        const script = source.replace("'__MRP_CONFIGURATION__'", () => JSON.stringify(config));
        preview(
          title,
          `<strong>Connect ${esc(sender)}</strong>
          <p>This private setup script expires in 15 minutes. Do not share it.</p>
          <p>1. Copy the script. Open <a href="https://script.google.com/create" target="_blank" rel="noopener noreferrer">Google Apps Script</a> as ${esc(sender)}.</p>
          <p>2. Replace the starter code, save, select <strong>setup</strong> and click <strong>Run</strong>. Approve Google’s permissions to start automatic emails.</p>
          <p>3. Return here and check the connection. Existing bookings won’t be emailed on setup.</p>
          <div class="ops"><button type="button" id="copy-mail" class="btn btn-primary">Copy setup script</button>${action('mail-settings', 'Check connection')}${action('mail-disconnect', 'Cancel setup', '', 'ghost')}</div>`
        );
        const copy = modal().querySelector('#copy-mail');
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(script);
            copy.textContent = 'Copied';
          } catch {
            const area = document.createElement('textarea');
            area.readOnly = true;
            area.setAttribute('aria-label', 'Private setup script');
            area.value = script;
            copy.replaceWith(area);
            area.select();
          }
        };
        modal().addEventListener(
          'close',
          () => {
            if (
              copy.isConnected ||
              modal().querySelector('textarea[aria-label="Private setup script"]')
            )
              modal().replaceChildren();
          },
          { once: true }
        );
      } catch (error) {
        const alert = form.querySelector('[role=alert]');
        alert.hidden = false;
        alert.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    };
  }
  async function details(id) {
    const container = modal().querySelector('[data-mail-status]');
    if (!container) return;
    try {
      const info = await request('booking_email', { bid: id });
      if (!container.isConnected || !modal().open) return;
      if (!info.enabled) {
        container.textContent = 'Automatic emails are off.';
        return;
      }
      if (!info.email) {
        container.textContent =
          'No valid email on the active customer record. Update Customers to send a slip.';
        return;
      }
      const label = info.state || 'Not sent';
      const review = ['Check Gmail', 'Failed'].includes(label);
      container.innerHTML = `<strong>Booking email · ${esc(label)}</strong>
        <p>${esc(info.email)}${info.changed ? ' · ' + timestamp(info.changed) : ''}</p>
        ${review ? '<small>Check Gmail before resending to avoid a duplicate.</small>' : ''}
        <div class="ops">${action('mail-check', 'Refresh status', id, 'ghost')}
        ${canBook() && !['Sending', 'Queued'].includes(label) ? action('mail-resend', info.state ? 'Resend slip' : 'Email slip', id) : ''}</div>`;
      container.dataset.recipient = info.email;
    } catch {
      container.textContent = 'Email status unavailable.';
    }
  }
  async function handle(op, id) {
    if (op === 'mail-settings') return settings();
    if (
      op === 'mail-disconnect' &&
      window.confirm(
        'Stop automatic emails and discard unsent slips? A message already being sent may still arrive.'
      )
    ) {
      await request('booking_sender', { command: 'disconnect' });
      modal().close();
      toast('Booking emails are off');
    }
    if (op === 'mail-check') return details(id);
    if (op === 'mail-resend') {
      const expected = modal().querySelector('[data-mail-status]')?.dataset.recipient;
      if (!expected || !window.confirm('Send the current reservation slip to ' + expected + '?'))
        return;
      await request('booking_email', { bid: id, resend: true, expected });
      toast('Reservation slip queued');
      await details(id);
    }
  }
  return { handle, details };
}
