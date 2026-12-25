import { escapeHtml as esc } from './inputs.js';
import { parkToday } from './month.js';
import { timestamp, unresolved, slot, shift } from './operations.js';
import { windowStats } from './park.js';

const $ = (s) => document.querySelector(s);
const rights = {
  booking: 'Manage bookings',
  payment: 'Record payments',
  customer: 'Edit customers',
  inventory: 'Manage equipment'
};
const widgets = {
  metrics: 'Overview cards',
  upcoming: 'Upcoming and stock',
  daily: 'Daily operations',
  charts: 'Collections and popularity',
  recent: 'Recent updates',
  usage: 'Facility utilization'
};
const panel = (title, content, open = false) =>
  `<details class="panel fold" ${open ? 'open' : ''}><summary>${esc(title)}</summary><div class="fold-content">${content}</div></details>`;
const options = (list, selected) =>
  list
    .map(
      ([id, text]) =>
        `<option value="${esc(id)}" ${selected === id ? 'selected' : ''}>${esc(text)}</option>`
    )
    .join('');
const select = (label, name, list, selected) =>
  `<label class="field">${label}<select name="${name}" required>${options(list, selected)}</select></label>`;
const tick = (name, label, checked) =>
  `<label class="tick"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}> ${esc(label)}</label>`;
const list = (rows, empty = 'Nothing to review.') =>
  rows.join('') || `<p class="muted">${empty}</p>`;
const line = (title, note, actions = '') =>
  `<div class="line"><div><strong>${esc(title)}</strong><small>${esc(note)}</small></div><div class="ops">${actions}</div></div>`;
const asFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
export function createWorkflows({
  state,
  db,
  action,
  field,
  dialog,
  preview,
  commit,
  runOp,
  admin,
  amount,
  render,
  updateAccount,
  openBooking,
  showToast,
  changeBooking
}) {
  const data = () => state.overview;
  const can = (right) => data()?.rights?.includes(right);
  const call = (cmd, p) => db.rpc('park_action', { cmd, p });
  const save = (cmd, p, msg = 'Saved') => runOp(call(cmd, p)).then(() => msg);
  const emp = (id) => state.employees.find((e) => e.userId === id);
  const person = (id) => emp(id)?.name || 'Staff';
  const event = (id) => state.bookings.find((b) => b.id === id);
  const item = (id) => state.equipment.find((i) => i.id === id)?.name || 'Equipment';
  const receipt = (id) => state.receipts.find((r) => r.id === id);
  const customer = (id) => state.customers.find((c) => c.id === id)?.name || 'Archived';
  const button = (op, label, id = '', style) => action('wf-' + op, label, id, style);
  const note = (label) => field(label, 'note', 'text', '', 'required maxlength="300"');
  const today = parkToday;
  const fileLink = (f) => button('download', f.filename, f.id);
  const watch = () =>
    data().stock.filter((s) => !s.resolved && (s.kind === 'Damage' || s.due <= today()));
  const hidden = (key) => state.user?.user_metadata?.hidden_widgets?.includes?.(key);
  const visible = (key, html) => (hidden(key) ? '' : html);
  let day = today(),
    mode = 'Month';
  function range() {
    const r = windowStats(state, day, mode);
    return `<section class="panel block range"><div class="range-top"><div><h2>Park activity</h2><small>${r.start} – ${r.end}</small></div><div class="ops"><select class="btn btn-secondary" aria-label="Dashboard range" id="range-mode">${options(
      ['Day', 'Week', 'Month', 'Year'].map((m) => [m, m]),
      mode
    )}</select><input class="search" id="range-day" type="date" value="${day}" aria-label="Dashboard date">${button('widgets', 'Customize')}</div></div>
  <div class="range-totals"><strong>${r.count} reservations</strong>${admin() ? `<strong>${amount(r.collected)} net collected</strong>` : ''}</div>
  ${visible('usage', panel('Facility utilization', `<p class="muted">Reserved hours as a share of calendar hours. Shared time is counted once.</p>${r.utilization.map((v) => `<div class="use-row"><span>${esc(v.name)}</span><meter max="100" value="${v.percent}"></meter><strong>${+v.hours.toFixed(2)} h · ${+v.percent.toFixed(2)}%</strong></div>`).join('')}`))}
  </section>`;
  }
  function daily() {
    const arrivals = state.bookings.filter(
      (b) => !b.archived && !b.training && b.rawDate === today() && b.status === 'Confirmed'
    );
    const returns = data().stock.filter((s) => s.kind === 'Loan' && !s.resolved);
    const balances = state.bookings.filter(
      (b) => unresolved(b) && !b.archived && !b.training && b.rawDate <= shift(today(), 7)
    );
    return visible(
      'daily',
      panel(
        `Front desk · ${arrivals.length} arrivals · ${returns.length} loans · ${balances.length} payment reminders`,
        list([
          ...arrivals.map((b) =>
            line(
              b.name,
              slot(b) + ' · ' + (b.arrived ? 'Checked in' : 'Expected'),
              action('info', 'View', b.id)
            )
          ),
          ...returns.map((s) =>
            line(
              item(s.item) + ' × ' + s.quantity,
              'Return by ' + s.due,
              button('resolve', 'Check in', s.id)
            )
          ),
          ...watch()
            .filter((s) => s.kind !== 'Loan')
            .map((s) => line(item(s.item), s.kind + ' · ' + s.note)),
          ...balances.map((b) =>
            line(
              b.customer,
              b.date +
                ' · ' +
                (b.paidCents == null
                  ? 'Check payment'
                  : amount(b.totalCents - b.paidCents) + ' due'),
              action('info', 'Review', b.id)
            )
          )
        ])
      )
    );
  }
  function queue() {
    return panel(
      'Waitlist (' + data().queue.length + ')',
      (can('booking') ? button('wait', 'Join waitlist') : '') +
        list(
          data().queue.map((q) =>
            line(
              q.title + ' · ' + customer(q.customer),
              q.facility +
                ' · ' +
                q.day +
                ' · ' +
                q.starts.slice(0, 5) +
                ' – ' +
                q.ends.slice(0, 5),
              can('booking')
                ? button('promote', 'Create booking', q.id) + button('remove', 'Remove', q.id)
                : ''
            )
          )
        )
    );
  }
  function bookingTools(b) {
    const files = data().files.filter((f) => f.booking === b.id);
    return `<img class="verify-code" alt="Staff verification QR" data-qr="${b.id}" hidden>
  <p>${[b.training ? 'Test transaction' : '', b.series ? 'Recurring event' : '', b.arrived ? 'Arrived ' + timestamp(b.arrived) : '', b.hold ? 'Hold until ' + timestamp(b.hold) : '', b.reason ? 'Cancelled · ' + esc(b.reason) : ''].filter(Boolean).join(' · ')}</p>
  <div class="ops">${can('booking') && !b.arrived && !b.archived && b.status === 'Confirmed' && b.rawDate === today() ? button('arrive', 'Check in', b.id, 'primary') : ''}${admin() ? button('training', b.training ? 'Mark official' : 'Mark as test', b.id) : ''}</div>
  ${panel(
    'Documents and receipts',
    `<div class="ops">${files.map(fileLink).join('')}${can('booking') ? button('upload', 'Attach document', b.id) : ''}</div>${list(
      state.receipts
        .filter((r) => r.booking === b.id)
        .map((r) =>
          line(
            (r.amount > 0 ? 'OR ' : 'Reference ') + (r.receipt || '—'),
            r.kind + ' · ' + amount(r.amount),
            can('payment')
              ? button('proof', 'Receipt image', r.id) +
                  (r.amount > 0 ? button('correct', 'Request reversal', r.id) : '')
              : ''
          )
        ),
      'No receipts.'
    )}`
  )}
  `;
  }
  async function qr(b) {
    const node = $('[data-qr]');
    if (!node) return;
    try {
      const { default: QR } = await import('qrcode');
      node.src = await QR.toDataURL(location.origin + '/#verify=' + b.id, {
        margin: 1,
        width: 168
      });
      await node.decode();
      node.hidden = false;
    } catch {
      node.alt = 'Use the printed reference for verification';
    }
  }
  function equipment() {
    const edit = can('inventory') && state.equipment.length;
    const entries = data().stock;
    return panel(
      'Equipment desk · ' + watch().length + ' due',
      `<div class="ops">${edit ? ['Loan', 'Damage', 'Maintenance'].map((k) => button('stock', k === 'Loan' ? 'Check out' : k, k)).join('') : ''}</div>${list(entries.map((s) => line(s.kind + ' · ' + item(s.item) + ' × ' + s.quantity, [s.note, event(s.booking)?.reference, timestamp(s.created), s.due ? 'Due ' + s.due : '', s.resolved ? 'Closed ' + timestamp(s.resolved) : ''].filter(Boolean).join(' · '), edit && !s.resolved ? button('resolve', s.kind === 'Loan' ? 'Check in' : 'Close', s.id) : '')))}
  ${admin() ? panel('Inventory adjustment history', list(state.activity.filter((a) => a.entity === 'equipment').map((a) => line(a.after_data?.name || a.before_data?.name, [timestamp(a.at_time), a.staff, 'Stock ' + (a.before_data?.stock ?? 0) + ' → ' + (a.after_data?.stock ?? 0), 'Damaged ' + (a.after_data?.damaged ?? 0), 'Missing ' + (a.after_data?.missing ?? 0)].join(' · '))))) : ''}`
    );
  }
  function reviews() {
    return panel(
      'Payment corrections (' + data().reviews.filter((r) => !r.decision).length + ' open)',
      list(
        data().reviews.map((r) => {
          const entry = receipt(r.receipt);
          return line(
            (entry?.receipt || 'Receipt') + ' · ' + amount(entry?.amount || 0),
            [
              r.reason,
              person(r.actor),
              timestamp(r.created),
              r.decision || 'Awaiting approval'
            ].join(' · '),
            admin() && !r.decision
              ? (r.actor !== state.user.id ? button('approve', 'Approve reversal', r.id) : '') +
                  button('reject', 'Reject', r.id)
              : ''
          );
        }),
        'Request a reversal from a payment’s History under Documents and receipts.'
      )
    );
  }
  function recovery() {
    return panel(
      'Recovery center',
      list(
        [
          ...state.bookings
            .filter((b) => b.archived)
            .map((b) => line(b.reference, b.name, action('archive', 'Restore', b.id))),
          ...state.customers
            .filter((c) => c.archived)
            .map((c) => line(c.name, 'Customer', action('customer-archive', 'Restore', c.id)))
        ],
        'No archived records.'
      )
    );
  }
  function security() {
    const d = data();
    return (
      panel(
        'Security and staff activity',
        `<div class="ops">${button('sessions', 'Active sessions')}${button('department', 'Department access')}${button('approval', d.approval ? 'Approval required' : 'Approval optional')}</div>
  <p>Last verified snapshot · ${d.backup ? timestamp(d.backup) : 'Pending'}</p>
  ${panel('Recent sign-in activity', list(d.attempts.map((a) => line(a.result, timestamp(a.started)))))}
  ${panel(
    'This month by staff member',
    list(
      state.employees.map((e) =>
        line(
          e.name,
          d.tasks
            .filter((t) => t.actor === e.userId)
            .map((t) => t.action + ' × ' + t.n)
            .join(' · ') || 'No changes'
        )
      )
    )
  )}`,
        true
      ) + recovery()
    );
  }
  const accessButton = (e) =>
    e.role === 'employee'
      ? button('rights', e.department + (e.expires ? ' · until ' + e.expires : ''), e.userId)
      : '';
  const settings = () =>
    `<div class="setting"><div><strong>Account security</strong><small>Use an authenticator and manage open sessions.</small></div><div class="ops">${button('sessions', 'Sessions')}${button('mfa', 'Authenticator')}</div></div><div class="setting"><span class="avatar" data-portrait="${state.user.id}">${esc(state.user.email?.[0]?.toUpperCase())}</span><strong>Personalize</strong><div class="ops">${button('portrait', 'Profile photo')}${button('widgets', 'Widgets')}</div></div>`;
  function accessForm(e, department) {
    const departments = data().departments;
    const checked =
      e?.access ||
      department?.allowed ||
      departments.find((d) => d.name === e?.department)?.allowed ||
      [];
    dialog(
      e ? 'Employee access' : 'Department permissions',
      e
        ? select(
            'Department',
            'department',
            departments.map((d) => [d.name, d.name]),
            e.department
          ) +
            field('Last working day (optional)', 'due', 'date', e.expires || '') +
            tick('inherit', 'Inherit department permissions', !e.access)
        : field(
            'Department name',
            'department',
            'text',
            department?.name || '',
            'required maxlength="50"'
          ),
      'Save permissions',
      (v) =>
        save(e ? 'access' : 'department', {
          id: e?.userId,
          department: v.department,
          due: v.due,
          rights: v.inherit ? undefined : Object.keys(rights).filter((r) => v[r])
        })
    );
    const controls = $('#app-dialog form');
    controls.querySelector('[role=alert]').insertAdjacentHTML(
      'beforebegin',
      `<fieldset class="permission-list"><legend>Allowed changes</legend>${Object.entries(rights)
        .map(([key, label]) => tick(key, label, checked.includes(key)))
        .join('')}</fieldset><small>Staff can still view shared park records.</small>`
    );
    if (e) {
      const show = () =>
        (controls.querySelector('fieldset').disabled = controls.elements.inherit.checked);
      controls.elements.inherit.onchange = show;
      show();
    }
  }
  async function sessions() {
    const rows = await runOp(db.rpc('park_sessions'));
    if (!state.authenticated) return;
    preview(
      'Active sessions',
      list(
        rows.map((s) =>
          line(
            s.staff + (s.mine ? ' · This session' : ''),
            [timestamp(s.started), s.device, s.second_factor ? 'Two-step verified' : '']
              .filter(Boolean)
              .join(' · '),
            s.mine ? '' : button('disconnect', 'Sign out', s.sid)
          )
        )
      )
    );
  }
  function upload(bid, id) {
    const type = bid && !id ? 'image/png,image/jpeg,application/pdf' : 'image/png,image/jpeg';
    dialog(
      bid ? 'Attach file' : 'Profile photo',
      `<label class="field">${bid && !id ? 'PDF or image' : 'JPEG or PNG'} · up to 2 MB<input type="file" name="upload" required accept="${type}"></label><small>Only upload files authorized for shared park staff access.</small>`,
      'Save file',
      async () => {
        const file = $('#app-dialog input[type=file]').files[0];
        if (!file || file.size > 2097152 || !type.split(',').includes(file.type))
          throw Error('Check the file type and size.');
        return save('upload', {
          booking: bid,
          id,
          filename: file.name,
          mime: file.type,
          content: await asFile(file)
        });
      }
    );
  }
  async function getFile(fid) {
    const user = state.user;
    const file = await runOp(db.rpc('park_file', { fid }));
    if (user !== state.user || !file) return;
    return { ...file, url: 'data:' + file.mime + ';base64,' + file.content.replace(/\s/g, '') };
  }
  function bind() {
    if ($('#range-mode')) {
      $('#range-mode').onchange = (e) => {
        mode = e.target.value;
        render();
      };
      $('#range-day').onchange = (e) => {
        if (e.target.value) {
          day = e.target.value;
          render();
        }
      };
    }
    for (const node of document.querySelectorAll('[data-portrait]')) {
      const found = data()?.files?.find((f) => f.portrait === node.dataset.portrait);
      if (found)
        getFile(found.id)
          .then((f) => {
            if (f && node.isConnected) {
              const image = new Image();
              image.src = f.url;
              image.alt = '';
              node.replaceChildren(image);
            }
          })
          .catch(() => {});
    }
  }

  function stockForm(kind) {
    const bookingOptions = state.bookings.filter(
      (b) =>
        b.status === 'Confirmed' &&
        !b.archived &&
        !b.returned &&
        b.rawDate === today() &&
        Object.keys(b.gear).length
    );
    if (kind === 'Loan' && !bookingOptions.length)
      throw Error('Assign equipment to a confirmed booking for today first.');
    const loan = kind === 'Loan';
    dialog(
      kind,
      (loan
        ? select(
            'Booking',
            'booking',
            bookingOptions.map((b) => [b.id, b.reference + ' · ' + b.name])
          )
        : '') +
        select(
          'Item',
          'id',
          state.equipment.map((i) => [i.id, i.name])
        ) +
        field('Quantity', 'quantity', 'number', 1, 'required min="1"') +
        (kind === 'Damage'
          ? '<small>Damaged units are removed from usable stock. Update the inventory count after repairs.</small>'
          : field(loan ? 'Return by' : 'Service date', 'due', 'date', today(), 'required')) +
        note(loan ? 'Borrower or responsible staff' : 'Details'),
      'Record',
      (v) => save(kind, v)
    );
    if (loan) {
      const f = $('#app-dialog form').elements;
      f.booking.onchange = () => {
        const gear = event(f.booking.value).gear;
        f.id.innerHTML = options(
          Object.entries(gear).map(([id, n]) => [id, item(id) + ' · ' + n + ' assigned'])
        );
      };
      f.booking.onchange();
    }
  }
  function waitForm() {
    const customers = state.customers.filter((c) => !c.archived);
    if (!customers.length) throw Error('Add a customer in Customers first.');
    dialog(
      'Add to waitlist',
      select(
        'Customer',
        'id',
        customers.map((c) => [c.id, c.name])
      ) +
        note('Event name') +
        select(
          'Facility',
          'facility',
          state.venues.map((v) => [v.name, v.name])
        ) +
        field('Preferred date', 'due', 'date', today(), 'required') +
        field('From', 'start', 'time', '', 'required') +
        field('Until', 'end', 'time', '', 'required') +
        field('Guests', 'quantity', 'number', 1, 'min="1" required'),
      'Join waitlist',
      (v) => save('wait', { ...v, end: v.end === '00:00' ? '24:00' : v.end })
    );
  }
  async function handle(op, id) {
    const d = data();
    switch (op.slice(3)) {
      case 'wait':
        return waitForm();
      case 'remove':
        if (confirm('Remove this waitlist entry?')) await commit(call('remove', { id }));
        break;
      case 'promote':
        return openBooking(
          null,
          d.queue.find((q) => q.id === id)
        );
      case 'arrive':
        return commit(call('arrive', { id }));
      case 'stock':
        return stockForm(id);
      case 'resolve':
        if (confirm('Close this record? For a loan, confirm the items were returned.'))
          await commit(call('resolve', { id }));
        break;
      case 'training': {
        const b = event(id);
        return dialog(
          b.training ? 'Include in official totals' : 'Exclude from official totals',
          note('Reason') +
            '<small>Changes reporting only. Schedule and stock allocations remain in place.</small>',
          'Confirm',
          (v) => save('training', { ...v, id, enabled: !b.training })
        );
      }
      case 'correct':
        return dialog(
          'Request payment reversal',
          note('Reason for correction') +
            '<small>A different administrator must approve. Record the corrected payment separately after reversal.</small>',
          'Submit',
          (v) => save('correction', { ...v, id })
        );
      case 'approve':
      case 'reject':
        if (
          confirm(
            op === 'wf-approve'
              ? 'Reverse the entire entry in the ledger? This will not issue a cash refund.'
              : 'Reject this request?'
          )
        )
          await commit(
            call('decide', { id, decision: op === 'wf-approve' ? 'Approved' : 'Rejected' })
          );
        break;
      case 'department':
        return preview(
          'Department access',
          d.departments
            .map((a) =>
              line(
                a.name,
                a.allowed.map((k) => rights[k]).join(', ') || 'View only',
                button('policy', 'Edit', a.name)
              )
            )
            .join('') + button('policy', 'Add department')
        );
      case 'policy':
        return accessForm(
          null,
          d.departments.find((a) => a.name === id)
        );
      case 'rights':
        return accessForm(emp(id));
      case 'approval':
        if (
          confirm(
            d.approval
              ? 'Allow employees to confirm bookings?'
              : 'Require administrator approval for confirmations?'
          )
        )
          await commit(call('approval', { enabled: !d.approval }));
        break;
      case 'sessions':
        return sessions();
      case 'disconnect':
        if (confirm('End park access for this session?'))
          await commit(db.rpc('park_disconnect', { target: id }));
        break;
      case 'portrait':
        return upload();
      case 'upload':
        return upload(id);
      case 'proof':
        return upload(receipt(id).booking, id);
      case 'download': {
        const f = await getFile(id);
        if (!f) return;
        const a = document.createElement('a');
        a.download =
          'MRP-' +
          id +
          { 'image/png': '.png', 'image/jpeg': '.jpg', 'application/pdf': '.pdf' }[f.mime];
        a.href = f.url;
        a.click();
        break;
      }
      case 'widgets':
        return dialog(
          'Dashboard widgets',
          Object.entries(widgets)
            .map(([key, label]) => tick(key, label, !hidden(key)))
            .join(''),
          'Save layout',
          (v) =>
            updateAccount({ data: { hidden_widgets: Object.keys(widgets).filter((k) => !v[k]) } })
        );
      case 'mfa':
        return enroll();
    }
  }
  async function enroll() {
    const mfa = db.auth.mfa;
    const factors = await runOp(mfa.listFactors());
    if (factors.totp.length)
      return preview(
        'Authenticator enabled',
        '<p>Two-step verification is active. Keep your authenticator available when you sign in.</p>'
      );
    const factor = await runOp(
      mfa.enroll({
        factorType: 'totp',
        friendlyName: 'MRP ' + Date.now(),
        issuer: 'Maybunga Rainforest Park'
      })
    );
    if (!state.authenticated) return;
    dialog(
      'Set up authenticator',
      `<p>Scan this code in your authenticator. Keep the app available for future sign-ins.</p><img class="mfa-img" alt="Authenticator enrollment" src="${esc(factor.totp.qr_code)}">` +
        field(
          'Six-digit code',
          'code',
          'text',
          '',
          'required inputmode="numeric" pattern="[0-9]{6}"'
        ),
      'Verify',
      async (v) => {
        await runOp(mfa.challengeAndVerify({ factorId: factor.id, code: v.code }));
        return 'Authenticator verified';
      }
    );
    $('#app-dialog').onclose = () => $('#app-dialog .mfa-img')?.remove();
  }
  function bindDrag(changeDay) {
    let dragging;
    for (const element of document.querySelectorAll('[data-drag]')) {
      element.ondragstart = (e) => {
        dragging = element.dataset.drag;
        e.dataTransfer.setData('text/plain', dragging);
      };
      element.ondragend = () => {
        dragging = null;
      };
    }
    for (const cell of document.querySelectorAll('[data-day]')) {
      cell.ondragover = (e) => {
        if (dragging) e.preventDefault();
      };
      cell.ondrop = async (e) => {
        e.preventDefault();
        const b = event(dragging);
        const date = cell.dataset.day;
        if (!b || b.rawDate === date || !can('booking')) return;
        if (!confirm('Move ' + b.name + ' to ' + date + ' at ' + slot(b) + '?')) return;
        try {
          await runOp(changeBooking(b, { moveTo: date }));
          changeDay(date);
          await commit(db.rpc('park_member'));
        } catch (error) {
          showToast(error.message);
        }
      };
    }
  }
  return {
    queue,
    range,
    daily,
    visible,
    bookingTools,
    qr,
    security,
    equipment,
    settings,
    reviews,
    bind,
    handle,
    accessButton,
    bindDrag,
    can
  };
}
