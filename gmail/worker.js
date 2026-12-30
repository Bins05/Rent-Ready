/* global MailApp, UrlFetchApp, Session, PropertiesService, ScriptApp, Utilities, LockService */
/* Private Google Apps Script. Run setup once in the park's dedicated Gmail account.
   MRP replaces the configuration below. The setup code is single-use. */
const parkConfig = '__MRP_CONFIGURATION__';
const parkName = 'Maybunga Rainforest Park';

// eslint-disable-next-line no-unused-vars -- Google Apps Script editor entry point
function setup() {
  const sender = Session.getEffectiveUser().getEmail().toLowerCase();
  if (sender !== parkConfig.sender)
    throw Error('Open this project with the selected Gmail account.');
  const store = PropertiesService.getUserProperties();
  if (store.getProperty('key')) throw Error('Already installed. Use a new project to reconnect.');
  MailApp.getRemainingDailyQuota();
  const trigger = ScriptApp.newTrigger('sendParkSlips').timeBased().everyMinutes(5).create();
  try {
    const result = contactPark('pair', parkConfig.code);
    if (!result.key) throw Error('Generate a new script in MRP settings.');
    store.setProperty('key', result.key);
  } catch (error) {
    ScriptApp.deleteTrigger(trigger);
    throw error;
  }
}

function contactPark(command, credential, delivery) {
  const response = UrlFetchApp.fetch(parkConfig.url + '/rest/v1/rpc/deliver_booking_email', {
    method: 'post',
    headers: { apikey: parkConfig.publicKey },
    contentType: 'application/json',
    followRedirects: false,
    muteHttpExceptions: true,
    payload: JSON.stringify({ command, credential, sender: parkConfig.sender, delivery })
  });
  if (response.getResponseCode() !== 200) {
    const message = JSON.parse(response.getContentText()).message;
    if (message === 'Sender disconnected') {
      PropertiesService.getUserProperties().deleteProperty('key');
      ScriptApp.getProjectTriggers()
        .filter((t) => t.getHandlerFunction() === 'sendParkSlips')
        .forEach((t) => ScriptApp.deleteTrigger(t));
    }
    throw Error(
      command === 'pair'
        ? 'Check the Gmail account and use a fresh setup script.'
        : 'Check the connection in MRP settings.'
    );
  }
  return JSON.parse(response.getContentText());
}

// eslint-disable-next-line no-unused-vars -- Google time trigger entry point
function sendParkSlips() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try {
    const key = PropertiesService.getUserProperties().getProperty('key');
    if (!key || Session.getEffectiveUser().getEmail().toLowerCase() !== parkConfig.sender) return;
    let images;
    const limit = Math.min(8, MailApp.getRemainingDailyQuota());
    for (let i = 0; i < limit; i++) {
      const job = contactPark('next', key);
      if (!job.ticket) return;
      let message;
      try {
        if (!images) images = parkImages();
        message = parkMessage(job, images);
      } catch {
        contactPark('retry', key, job.ticket);
        continue;
      }
      try {
        MailApp.sendEmail(message);
      } catch {
        // A transport error can be ambiguous. Ask staff to check before resending.
        contactPark('failed', key, job.ticket);
        return;
      }
      // Never retry a send if only the database acknowledgement failed.
      contactPark('sent', key, job.ticket);
    }
  } finally {
    lock.releaseLock();
  }
}

function parkImages() {
  const images = {};
  for (const [id, file] of [
    ['seal', 'pasig-seal.png'],
    ['city', 'pasig.png']
  ]) {
    try {
      const blob = UrlFetchApp.fetch(parkConfig.origin + '/' + file).getBlob();
      if (blob.getContentType() === 'image/png') images[id] = blob;
    } catch {
      // A missing logo must not prevent delivery.
    }
  }
  return images;
}

function parkMessage(job, images) {
  const escape = (value) =>
    String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  const pesos = (n) =>
    n == null
      ? 'Not recorded'
      : 'PHP ' + (n / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const status = job.status.charAt(0).toUpperCase() + job.status.slice(1);
  const rows = [
    ['Booking reference', job.reference],
    ['Status', status],
    ['Booked by', job.customer],
    ['Event', job.event],
    ['Facility', job.facility],
    ['Event date', job.date],
    ['Time (Manila)', job.start + ' – ' + job.end],
    ['Guests', job.guests ?? 'Not specified'],
    ['Total charge', pesos(job.total)],
    ['Reservation payment', pesos(job.deposit)],
    ['Net paid', pesos(job.paid)]
  ];
  if (job.status !== 'cancelled')
    rows.push([
      'Balance',
      pesos(job.total === 0 ? 0 : job.paid == null ? null : job.total - job.paid)
    ]);
  for (const [kind, number, amount] of job.receipts || []) {
    rows.push([
      kind + (kind === 'Refund' ? ' · ref. ' : ' · OR ') + (number || 'not recorded'),
      pesos(amount)
    ]);
  }
  const note =
    (job.status === 'pending'
      ? 'This request is awaiting confirmation. '
      : job.status === 'cancelled'
        ? 'Cancellation does not confirm a refund. '
        : '') +
    'Keep your official cashier receipt as proof of payment. This reservation slip is for your records.';
  const html = (pdf) => {
    const logo = (id, width) => {
      if (!images[id]) return '';
      const src = pdf
        ? 'data:image/png;base64,' + Utilities.base64Encode(images[id].getBytes())
        : 'cid:' + id;
      return (
        '<img width="' +
        width +
        '" src="' +
        src +
        '" alt="Pasig" style="vertical-align:middle;margin-right:14px">'
      );
    };
    return (
      '<html><head><meta charset="utf-8"></head><body style="font:14px Arial,sans-serif;color:#173459">' +
      '<div style="max-width:600px;margin:auto;padding:18px;border-top:5px solid #2055bb">' +
      logo('seal', 48) +
      logo('city', 108) +
      '<p style="color:#2055bb"><strong>' +
      parkName +
      '</strong></p><h2>' +
      escape(job.reason) +
      '</h2>' +
      '<table style="width:100%;border-collapse:collapse" cellpadding="7">' +
      rows
        .map(
          ([label, value]) =>
            '<tr style="border-bottom:1px solid #dae4ef"><td style="width:42%">' +
            escape(label) +
            '</td><td><strong>' +
            escape(value) +
            '</strong></td></tr>'
        )
        .join('') +
      '</table><p style="line-height:1.5">' +
      note +
      '</p></div></body></html>'
    );
  };
  const pdf = Utilities.newBlob(html(true), 'text/html', 'slip.html')
    .getAs('application/pdf')
    .setName(job.reference + '.pdf');
  return {
    name: parkName,
    to: job.to,
    subject: parkName + ' | ' + job.reason + ' | ' + job.reference,
    body: [parkName, job.reason, ...rows.map((row) => row.join(' — ')), note].join('\n'),
    htmlBody: html(false),
    attachments: [pdf],
    ...(Object.keys(images).length ? { inlineImages: images } : {})
  };
}
