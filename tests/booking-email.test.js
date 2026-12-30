import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../gmail/worker.js', import.meta.url), 'utf8');
const config = {
  sender: 'test.sender@gmail.com',
  publicKey: 'publishable',
  code: 'temporary',
  url: 'https://park.invalid',
  origin: 'https://park.invalid'
};
const job = {
  reason: 'Booking received',
  status: 'pending',
  ticket: 'one',
  to: 'customer@example.invalid',
  customer: 'Guest <name>',
  reference: 'MRP-2027-00000001',
  event: 'Picnic & games',
  facility: 'Park Pavilion',
  date: '2027-01-02',
  start: '08:00',
  end: '10:00',
  guests: 10,
  total: 100000,
  paid: 40000,
  deposit: 30000,
  receipts: [
    ['Reservation', '000123', 30000],
    ['Payment', '000123', 10000]
  ]
};

function sandbox({ account = config.sender, quota = 3, fail = '', record = job } = {}) {
  const sent = [],
    calls = [],
    store = new Map(),
    queue = [record];
  const trigger = {
    timeBased: () => trigger,
    everyMinutes: (n) => {
      assert.equal(n, 5);
      return trigger;
    },
    create: () => trigger
  };
  const runtime = {
    Session: { getEffectiveUser: () => ({ getEmail: () => account }) },
    PropertiesService: {
      getUserProperties: () => ({
        getProperty: (k) => store.get(k),
        setProperty: (k, v) => store.set(k, v)
      })
    },
    ScriptApp: {
      newTrigger: (name) => {
        assert.equal(name, 'sendParkSlips');
        return trigger;
      }
    },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    MailApp: {
      getRemainingDailyQuota: () => quota,
      sendEmail: (m) => {
        sent.push(m);
        if (fail === 'gmail') throw Error('uncertain');
      }
    },
    Utilities: {
      base64Encode: () => 'IMAGE',
      newBlob: (html) => ({
        getAs: (type) => {
          assert.equal(type, 'application/pdf');
          if (fail === 'pdf') throw Error('unavailable');
          return { setName: (name) => ({ name, html }) };
        }
      })
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        if (url.endsWith('.png'))
          return { getBlob: () => ({ getBytes: () => [], getContentType: () => 'image/png' }) };
        assert.equal(url, config.url + '/rest/v1/rpc/deliver_booking_email');
        const { command, credential, delivery, sender } = JSON.parse(options.payload);
        assert.equal(sender, config.sender);
        assert.equal(credential, command === 'pair' ? config.code : 'scoped');
        if (!['pair', 'next'].includes(command)) assert.equal(delivery, job.ticket);
        calls.push(command);
        if (command === fail) throw Error('network');
        const response =
          command === 'pair' ? { key: 'scoped' } : command === 'next' ? queue.shift() || {} : {};
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(response) };
      }
    }
  };
  runInNewContext(source.replace("'__MRP_CONFIGURATION__'", JSON.stringify(config)), runtime);
  return { calls, sent, setup: runtime.setup, run: runtime.sendParkSlips };
}

test('dedicated sender only and no claims without quota', () => {
  const wrong = sandbox({ account: 'wrong@gmail.com' });
  assert.throws(wrong.setup, /selected Gmail account/);
  assert.deepEqual(wrong.calls, []);
  const full = sandbox({ quota: 0 });
  full.setup();
  full.run();
  assert.deepEqual(full.calls, ['pair']);
});

test('one branded customer slip with escaped details, original OR and net balance', () => {
  const app = sandbox();
  app.setup();
  app.run();
  app.run();
  assert.deepEqual(app.calls, ['pair', 'next', 'sent', 'next', 'next']);
  assert.equal(app.sent.length, 1);
  const m = app.sent[0];
  assert.equal(m.to, job.to);
  assert.match(m.body, /Balance — PHP 600.00/);
  assert.match(m.body, /awaiting confirmation/);
  assert.match(m.htmlBody, /Guest &lt;name&gt;/);
  assert.match(m.htmlBody, /OR 000123/);
  assert.match(m.htmlBody, /cid:seal/);
  assert.equal(m.attachments[0].name, job.reference + '.pdf');
  assert.match(m.attachments[0].html, /data:image\/png;base64,IMAGE/);
  assert.match(m.attachments[0].html, /official cashier receipt/);
});
test('unknown payments are not misrepresented and cancelled slips omit balance', () => {
  for (const status of ['pending', 'cancelled']) {
    const app = sandbox({ record: { ...job, paid: null, receipts: null, status } });
    app.setup();
    app.run();
    assert.match(app.sent[0].body, /Net paid — Not recorded/);
    if (status === 'cancelled') assert.doesNotMatch(app.sent[0].body, /Balance/);
  }
});
test('retry PDF failures only, never automatically repeat ambiguous sends', () => {
  const pdf = sandbox({ fail: 'pdf' });
  pdf.setup();
  pdf.run();
  assert.deepEqual(pdf.calls, ['pair', 'next', 'retry', 'next']);
  assert.equal(pdf.sent.length, 0);
  const gmail = sandbox({ fail: 'gmail' });
  gmail.setup();
  gmail.run();
  assert.deepEqual(gmail.calls, ['pair', 'next', 'failed']);
  const ack = sandbox({ fail: 'sent' });
  ack.setup();
  assert.throws(ack.run, /network/);
  ack.run();
  assert.equal(ack.sent.length, 1);
  assert.deepEqual(ack.calls, ['pair', 'next', 'sent', 'next']);
});
