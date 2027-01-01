import { bookingMail } from './booking-email.js';
import { dashboard } from './dashboard.js';
import { createWorkflows } from './workflows.js';
import { official, rollup, checkPassword, timeline } from './park.js';
import { escapeHtml, bookingFields } from './inputs.js';
import { monitorIdle, minutesFor, timeouts } from './inactivity.js';
import {
  sharedRemaining,
  tooEarly,
  unresolved,
  matchingCustomer,
  timestamp,
  shift,
  weekStart,
  slot,
  active,
  overlaps,
  reserved,
  paymentState,
  period,
  reportData,
  bookingsInPeriod,
  facilitySummary
} from './operations.js';
import { paymentAmounts, peso } from './payments.js';
import { historyLines } from './history.js';
import { bookingClosure, closureFor, closureLabel, closuresOn } from './closures.js';
import { holidayOn } from './holidays.js';
import { monthDays, parkToday } from './month.js';
import { createClient } from '@supabase/supabase-js';

let linkLogin = /[&#]type=(signup|magiclink|invite|recovery)(?:&|$)/.test(window.location.hash);
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

const state = {
  authenticated: false,
  role: 'employee',
  user: null,
  view: 'dashboard',
  bookings: [],
  equipment: [],
  employees: [],
  customers: [],
  receipts: [],
  venues: [],
  closures: [],
  activity: [],
  logins: [],
  overview: null,
  failed: []
};

const $ = (selector) => document.querySelector(selector);
const formatDate = (value) =>
  value
    ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', {
        month: 'short',
        day: '2-digit',
        year: 'numeric'
      })
    : 'No date';
const formatLongDate = (value) =>
  value
    ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', {
        weekday: 'short',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
      })
    : 'No date';
const normalizeBooking = (booking) => ({
  id: booking.id,
  training: booking.training,
  hold: booking.hold_until,
  reason: booking.cancellation_reason,
  arrived: booking.arrived_at,
  series: booking.series_id,
  ownerId: booking.owner_id,
  reference: booking.reference,
  archived: booking.archived,
  start: booking.starts.slice(0, 5),
  end: booking.ends.slice(0, 5),
  contact: booking.contact || '',
  guests: booking.guests,
  gear: booking.gear,
  returned: booking.returned,
  updated: booking.updated_at,
  name: booking.event_name,
  remarks: booking.remarks || '',
  facility: booking.facility || '',
  customer: booking.customer_name,
  customerId: booking.customer_id,
  rawDate: booking.rental_date,
  date: formatDate(booking.rental_date),
  status: booking.status[0].toUpperCase() + booking.status.slice(1),
  totalCents: booking.total_cents,
  paidCents: booking.paid_cents ?? null,
  reservationCents: booking.reservation_cents ?? 0,
  receipt: booking.or_number || '',
  revision: booking.revision,
  total: (booking.total_cents || 0) / 100,
  createdAt: booking.created_at
});
const normalizeEquipment = (item) => ({
  id: item.id,
  ownerId: item.owner_id,
  name: item.name,
  stock: item.stock,
  damaged: item.damaged,
  missing: item.missing
});
const normalizeEmployee = (employee) => ({
  id: employee.id,
  access: employee.access_list,
  expires: employee.valid_through,
  userId: employee.user_id,
  name: employee.full_name,
  email: employee.email,
  role: employee.role,
  active: employee.active
});
const normalizeCustomer = (customer) => ({
  id: customer.id,
  archived: customer.archived,
  ownerId: customer.owner_id,
  name: customer.full_name,
  email: customer.email || '',
  phone: customer.phone || ''
});

function statusClass(status) {
  return status.toLowerCase();
}
const countLabel = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
const basics = ['Tables', 'Chairs'];
function facilityOptions(selected) {
  return choices(
    state.venues.map((v) => v.name),
    selected
  );
}
function facilityField(selected) {
  return `<label class="field">Facility<select name="facility" required><option value="">Select a facility</option>${facilityOptions(selected)}</select></label>`;
}
function deleteButton(type, row) {
  if (!admin()) return '';
  return `<button class="btn btn-danger btn-ghost" data-delete-${type}="${row.id}">Delete</button>`;
}
function equipmentList() {
  const missing = basics.filter(
    (name) =>
      !state.equipment.some(
        (item) =>
          item.name.trim().toLowerCase().replace(/s$/, '') === name.toLowerCase().slice(0, -1)
      )
  );
  const rows = [...state.equipment, ...missing.map((name) => ({ name }))];
  return (
    wf.equipment() +
    `<section class="panel inventory"><div class="panel-head"><h2>Equipment <small>(${state.equipment.length})</small></h2><button class="btn btn-secondary" data-action="new-equipment">+ Add item</button></div>
 <div class="inventory-tools"><label>Availability <input id="inventory-day" type="date" value="${inventoryDate}"></label><input class="search" type="search" aria-label="Search equipment" placeholder="Search equipment…" id="item-search"><label><input id="low-only" type="checkbox">Low stock (2 or fewer)</label></div><p class="empty" id="no-items" hidden>No matching items.</p>
 <ul>${rows
   .map(
     (item) =>
       `<li data-stock="${item.stock ?? ''}"><strong>${escapeHtml(item.name)}</strong>${
         item.id
           ? `
 <span>${capacityLeft(item, inventoryDate)} available / ${item.stock} total<small>${reserved(onDay(inventoryDate), item.id)} peak reserved · ${item.damaged} damaged · ${item.missing} missing</small></span>
 <button class="btn btn-ghost" data-edit-item="${item.id}" aria-label="Edit ${escapeHtml(item.name)}">Edit</button>
 ${deleteButton('equipment', item)}`
           : `<button class="btn btn-secondary" data-basic="${escapeHtml(item.name)}">Set quantity</button>`
       }</li>`
   )
   .join('')}</ul></section>`
  );
}
const bookingStatuses = ['Pending', 'Confirmed', 'Completed', 'Cancelled'];
function detailFields(booking) {
  return `<label class="field">Status<select class="status status-editor ${statusClass(booking?.status || 'Pending')}" name="status">${bookingStatuses.map((value) => `<option value="${value.toLowerCase()}" ${value === (booking?.status || 'Pending') ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
 <label class="field">Remarks (optional)<textarea name="remarks" rows="3" maxlength="1500" placeholder="Setup instructions, special requests or payment notes">${escapeHtml(booking?.remarks || '')}</textarea></label>`;
}
function listView(type) {
  if (type === 'equipment') return equipmentList();
  const options = bookingStatuses;
  const items = bookingsInPeriod(state.bookings, bookingRange(), archive);
  const rows = items
    .map(
      (
        i
      ) => `<tr data-status="${i.status}" data-facility="${escapeHtml(i.facility)}" data-training="${Boolean(i.training)}">
 <td><strong>${escapeHtml(i.name)}${i.training ? ' · TEST' : ''}</strong>${i.hold ? `<small>Hold until ${timestamp(i.hold)}</small>` : ''}${i.reason ? `<small>${esc(i.reason)}</small>` : ''}<button class="facility-edit"  data-op="info" data-id="${i.id}">${esc(i.reference)}</button><small>${esc(i.contact)}</small><small>${escapeHtml(i.customer)}${i.customerId ? '' : ' · No linked customer'}</small>${receiptNumbers(i)}${i.remarks ? `<small class="remarks">${escapeHtml(i.remarks)}</small>` : ''}</td>
 <td><button class="facility-edit" ${archive ? 'disabled' : ''} data-facility-id="${i.id}" aria-label="Edit facility for ${escapeHtml(i.name)}">${escapeHtml(i.facility || 'Unspecified')}</button></td>
 <td>${i.date}<small>${slot(i)}</small></td><td>${paymentSummary(i, true)}${badge(i)}</td><td><select class="status status-editor ${statusClass(i.status)}" ${archive ? 'disabled' : ''} data-booking-status="${i.id}" aria-label="Status for ${escapeHtml(i.name)}">${options.map((option) => `<option value="${option.toLowerCase()}" ${option === i.status ? 'selected' : ''}>${option}</option>`).join('')}</select></td>
 <td><div class="ops">${archive ? action('archive', 'Restore', i.id) : action('edit', 'Edit', i.id)}${action('info', 'Details', i.id, 'ghost')}</div></td></tr>`
    )
    .join('');
  return `<div class="page-intro"><div><h2>${archive ? 'Archived bookings' : 'Facility bookings'}</h2><p class="muted" id="booking-count" aria-live="polite"></p></div>
 <div class="ops">${action('archive-list', archive ? 'Current bookings' : 'Archive')}<button class="btn btn-primary" data-action="new-booking">+ New booking</button></div></div>
 <div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search bookings or OR number" aria-label="Search bookings">
 ${periodControls(eventPeriod)}<select class="btn btn-secondary" id="facility-filter" aria-label="Filter facility"><option value="">All facilities</option>${facilityOptions()}</select>
 <select class="btn btn-secondary" id="status-filter" aria-label="Filter status"><option value="">All statuses</option>${options.map((o) => '<option>' + o + '</option>').join('')}</select></div>
 <section class="panel table-wrap"><table><thead><tr><th>Event / Customer</th><th>Facility</th><th>Date</th><th>Payment status</th><th>Booking status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table><div class="empty" id="no-results" ${rows ? 'hidden' : ''}>${rows ? 'No matching bookings.' : 'No bookings yet.'}</div></section>`;
}

let dashboardList = 'upcoming';
let archivedContacts = false;
function customerView() {
  const contacts = state.customers.filter((c) => !!c.archived === archivedContacts);
  return (
    pageIntro(
      archivedContacts ? 'Archived customers' : 'Customer directory',
      contacts.length + ' contacts · Booking and payment history is retained.',
      action('contacts-toggle', archivedContacts ? 'Current customers' : 'Archive') +
        (archivedContacts
          ? ''
          : '<button class="btn btn-primary" data-action="new-customer">+ New customer</button>')
    ) +
    '<div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search customers…" aria-label="Search customers"></div>' +
    grid(
      ['Customer', 'Phone', 'Bookings', 'Actions'],
      contacts.map((c) => [
        `<strong>${esc(c.name)}</strong><small>${esc(c.email || 'No email')}</small>`,
        esc(c.phone || '—'),
        action(
          'customer-history',
          'History (' + state.bookings.filter((b) => b.customerId === c.id).length + ')',
          c.id
        ),
        `<div class="ops">${c.archived ? '' : action('customer-edit', 'Edit', c.id)}${admin() ? action('customer-archive', c.archived ? 'Restore' : 'Archive', c.id) : ''}</div>`
      ])
    )
  );
}
function customerHistory(c) {
  const bookings = state.bookings.filter((b) => b.customerId === c.id).reverse();
  preview(
    c.name,
    grid(
      ['Booking', 'Schedule', 'Payment'],
      bookings.map((b) => [
        action('info', b.reference, b.id) +
          `<small>${esc(b.facility)} · ${b.status}${b.archived ? ' · Archived' : ''}</small>`,
        b.date + ' · ' + slot(b),
        paymentSummary(b) + receiptNumbers(b)
      ])
    )
  );
}

let selectedDay = parkToday();
let calendarFacility = '';
function closureRange(c) {
  return c.starts === c.ends
    ? formatDate(c.starts)
    : formatDate(c.starts) + ' – ' + formatDate(c.ends);
}
function dayClosures() {
  const rows = closuresOn(state.closures, selectedDay, calendarFacility);
  const notices = rows
    .map(
      (c) => `<div class="closure-info">
    <strong>${esc(c.facility || 'Entire park')} closed</strong>
    <span>${esc(c.reason)}</span>
    ${c.starts !== c.ends ? `<small>${closureRange(c)}</small>` : ''}
    ${admin() ? action('unblock', c.starts === c.ends ? 'Reopen' : 'Reopen date range', c.id) : ''}
  </div>`
    )
    .join('');
  const canBlock = admin() && closureLabel(rows, state.venues, calendarFacility) !== 'Closed';
  return notices + (canBlock ? action('block', 'Block date', selectedDay) : '');
}
function calendarView() {
  const { prefix, label, cells } = monthDays(selectedDay);
  const today = parkToday();
  const week = weekStart(selectedDay);
  const dates =
    viewMode === 'Month'
      ? cells
      : viewMode === 'Week'
        ? Array.from({ length: 7 }, (_, i) => shift(week, i))
        : [selectedDay];
  const events = state.bookings.filter(
    (b) =>
      !b.archived &&
      (viewMode === 'Month' ? b.rawDate.startsWith(prefix) : dates.includes(b.rawDate)) &&
      (!calendarFacility || b.facility === calendarFacility)
  );
  const selected = events.filter((b) => b.rawDate === selectedDay);
  const selectedHoliday = holidayOn(selectedDay);
  const days = dates
    .map((date) => {
      if (!date) return '<span class="blank-day" aria-hidden="true"></span>';
      const rows = events.filter((b) => b.rawDate === date);
      const holiday = holidayOn(date);
      const detail = holiday ? `${holiday.name} · ${holiday.scope} · ${holiday.type}` : '';
      const closures = closuresOn(state.closures, date, calendarFacility);
      const closed = closureLabel(closures, state.venues, calendarFacility);
      const closureDetail = closures
        .map((c) => (c.facility || 'Entire park') + ' closed · ' + c.reason)
        .join(', ');
      const tooltip = [detail, closureDetail].filter(Boolean).join(' · ');
      const dayLabel = [
        formatLongDate(date),
        detail,
        closureDetail,
        countLabel(rows.length, 'booking')
      ]
        .filter(Boolean)
        .join(', ');
      return `<button class="day${holiday ? ' holiday' : ''}" data-day="${date}" aria-label="${esc(dayLabel)}" ${tooltip ? `title="${esc(tooltip)}"` : ''} aria-pressed="${date === selectedDay}" ${date === today ? 'aria-current="date"' : ''}>
 <span class="day-num">${Number(date.slice(-2))}</span>
 ${holiday ? `<span class="holiday-name"><span class="holiday-full">${esc(holiday.shortName || holiday.name)}</span><span class="holiday-compact">Holiday</span></span>` : ''}
 ${closed ? `<span class="blocked ${closed.toLowerCase()}">${closed}</span>` : ''}
 ${rows
   .slice(0, 2)
   .map(
     (b) =>
       `<span class="day-event ${statusClass(b.status)}" ${active(b) && wf.can('booking') ? `draggable="true" data-drag="${b.id}"` : ''}><i></i><span>${escapeHtml(b.facility || b.name)}</span></span>`
   )
   .join('')}
 ${rows.length > 2 ? `<small>+${rows.length - 2}</small>` : ''}</button>`;
    })
    .join('');
  return `<div class="ops modes">${['Month', 'Week', 'Day'].map((m) => action('mode', m, m, m === viewMode ? 'primary' : 'secondary')).join('')}<input type="date" class="search" id="jump-date" aria-label="Jump to date" value="${selectedDay}"></div><div class="month-tools"><div><h2 aria-live="polite" class="${viewMode === 'Day' && selectedHoliday ? 'holiday-date' : ''}">${viewMode === 'Month' ? label : viewMode === 'Week' ? formatDate(week) + ' – ' + formatDate(shift(week, 6)) : formatDate(selectedDay)}</h2><span>${events.length} booking${events.length === 1 ? '' : 's'} this ${viewMode.toLowerCase()}</span></div>
 <select id="cal-filter" class="btn btn-secondary" aria-label="Calendar facility"><option value="">All facilities</option>${facilityOptions(calendarFacility)}</select>
 <div class="month-buttons"><button class="btn btn-secondary" aria-label="Previous ${viewMode}" data-step="-1">‹</button><button class="btn btn-secondary" data-step="0">Today</button><button class="btn btn-secondary" aria-label="Next ${viewMode}" data-step="1">›</button></div></div>
 <div class="schedule mode-${viewMode.toLowerCase()}"><section class="panel" aria-label="${label}"><div class="month-grid" ${viewMode === 'Day' ? 'hidden' : ''}>${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => '<span class="weekday">' + d + '</span>').join('')}${days}</div>
 <div class="key">${bookingStatuses.map((s) => `<span class="${statusClass(s)}"><i></i>${s}</span>`).join('')}<span class="holiday-key"><i></i>Holiday</span></div><div class="block"><h3>Availability · ${formatDate(selectedDay)}</h3>${availability(selectedDay)}${timeline(state.venues, state.bookings, state.closures, selectedDay, calendarFacility)}</div></section>
 <section class="panel day-list"  aria-live="polite"><h3 class="${selectedHoliday ? 'holiday-date' : ''}">${formatLongDate(selectedDay)}</h3>
 ${selectedHoliday ? `<div class="holiday-info"><strong>${esc(selectedHoliday.name)}</strong><small>${esc(selectedHoliday.scope)} · ${esc(selectedHoliday.type)}</small></div>` : ''}
 ${dayClosures()}
 ${selected.map((b) => `<article><span class="status ${statusClass(b.status)}">${b.status}</span><h4>${slot(b)} · ${escapeHtml(b.name)}</h4>${action('info', b.reference, b.id, 'ghost')}<p>${escapeHtml(b.facility)} · ${escapeHtml(b.customer)}</p>${b.remarks ? `<p>${escapeHtml(b.remarks)}</p>` : ''}${b.receipt ? `<p>OR #${escapeHtml(b.receipt)}</p>` : ''}<div>${paymentSummary(b)}<button class="btn btn-secondary" data-details="${b.id}">Edit</button></div></article>`).join('') || `<p>${state.failed.includes('bookings') ? 'Schedule unavailable.' : calendarFacility ? 'No matching bookings.' : 'No bookings for this date.'}</p>`}
 <button class="btn btn-ghost" data-view="bookings">View all bookings →</button></section></div>`;
}
function bindCalendar() {
  $('#cal-filter').onchange = (e) => {
    calendarFacility = e.target.value;
    render();
    $('#cal-filter').focus();
  };
  document.querySelectorAll('[data-day], [data-step]').forEach(
    (button) =>
      (button.onclick = () => {
        const { day, step } = button.dataset;
        selectedDay =
          day ||
          (Number(step)
            ? viewMode === 'Month'
              ? monthDays(selectedDay, Number(step)).prefix + '-01'
              : shift(selectedDay, Number(step) * (viewMode === 'Week' ? 7 : 1))
            : parkToday());
        render();
        $(day ? `[data-day="${day}"]` : `[data-step="${step}"]`).focus({ preventScroll: true });
        if (day && window.innerWidth < 1100) {
          const list = $('.day-list');
          const first = list.querySelector('article') || list;
          const bottom = first.getBoundingClientRect().bottom;
          if (bottom > window.innerHeight)
            window.scrollBy(
              0,
              Math.min(
                bottom - window.innerHeight + 12,
                Math.max(0, list.getBoundingClientRect().top - 110)
              )
            );
        }
      })
  );
}
function captureBookingFilters() {
  if (state.view !== 'bookings') return;
  const filters = ['#table-search', '#facility-filter', '#status-filter'].map((id) => [
    id,
    $(id)?.value
  ]);
  return () => {
    if (state.view !== 'bookings' || !$('#table-search')) return;
    for (const [id, value] of filters) if (value !== undefined && $(id)) $(id).value = value;
    $('#table-search').oninput();
  };
}
function render() {
  if (['activity', 'admin'].includes(state.view) && !admin()) state.view = 'dashboard';
  const titles = {
    dashboard: 'Dashboard',
    payments: 'Payments',
    venues: 'Facilities',
    reports: 'Reports',
    activity: 'Activity logs',
    equipment: 'Equipment',
    bookings: 'Bookings',
    calendar: 'Calendar',
    customers: 'Customers',
    admin: 'Admin panel',
    settings: 'Settings'
  };
  $('#page-title').textContent = titles[state.view] || 'Dashboard';
  const pages = {
    dashboard: () => dashboard(state, parkToday(), dashboardList, capacityLeft),
    bookings: () => listView('bookings'),
    equipment: equipmentList,
    calendar: calendarView,
    customers: customerView,
    admin: adminPanel,
    settings,
    payments: paymentsView,
    venues: venuePage,
    activity: activityPage,
    reports: reportsView
  };
  const unavailable =
    state.view !== 'settings' &&
    state.failed.some((source) => {
      if (source === 'activity') return state.view === 'activity';
      if (source === 'logins') return state.view === 'admin';
      if (source === 'employees') return ['admin', 'reports'].includes(state.view);
      return true;
    });
  $('#main-content').innerHTML = unavailable
    ? '<section class="panel block"><h2>Unable to verify records</h2><p>Refresh before checking availability, totals or making changes.</p></section>'
    : pages[state.view]();
  bindOps();
  if (!unavailable && state.overview) {
    wf.bind();
    if (state.view === 'calendar')
      wf.bindDrag((date) => {
        selectedDay = date;
      });
    for (const [right, selectors] of Object.entries({
      booking:
        '[data-op="edit"],[data-op="archive"],[data-details],[data-booking-status],[data-action="new-booking"],[data-facility-id]',
      customer: '[data-op="customer-edit"],[data-action="new-customer"]',
      inventory: '[data-edit-item],[data-basic],[data-action="new-equipment"]'
    })) {
      if (!wf.can(right))
        document.querySelectorAll(selectors).forEach((el) => {
          el.disabled = true;
          el.title = 'View only';
        });
    }
  }
  if (state.view === 'settings') bindSettings();
  if (!unavailable && state.view === 'calendar') bindCalendar();
  if (state.failed.length)
    $('#main-content').insertAdjacentHTML(
      'afterbegin',
      '<p role="alert">Could not load ' +
        state.failed.join(', ') +
        '. <button data-action="retry" class="btn btn-secondary">Retry</button></p>'
    );
  document
    .querySelectorAll('tbody tr')
    .forEach((row) =>
      Array.from(row.cells).forEach(
        (cell, index) =>
          (cell.dataset.label = row.closest('table').rows[0].cells[index].textContent)
      )
    );
  document
    .querySelectorAll('.nav-item, #quick-nav button')
    .forEach((item) => item.classList.toggle('active', item.dataset.view === state.view));
  document.querySelectorAll('[data-view]').forEach(
    (item) =>
      (item.onclick = (event) => {
        event.preventDefault();
        if (item.dataset.view === 'bookings') archive = false;
        if (item.dataset.view === 'customers') archivedContacts = false;
        if (item.dataset.view === 'equipment' && state.view === 'dashboard')
          inventoryDate = parkToday();
        if (item.dataset.jump) {
          selectedDay = item.dataset.jump;
          calendarFacility = '';
        }
        state.view = item.dataset.view;
        render();
        if (item.dataset.venue && $('#facility-filter')) {
          $('#facility-filter').value = item.dataset.venue;
          $('#facility-filter').onchange();
        }
        closeMenu();
        document.documentElement.scrollTop = 0;
      })
  );
  const itemSearch = $('#item-search');
  if (itemSearch) {
    const applyItems = () => {
      let count = 0;
      document.querySelectorAll('.inventory li').forEach((row) => {
        row.hidden =
          !row
            .querySelector('strong')
            .textContent.toLowerCase()
            .includes(itemSearch.value.trim().toLowerCase()) ||
          ($('#low-only').checked && (!row.dataset.stock || Number(row.dataset.stock) > 2));
        if (!row.hidden) count++;
      });
      $('#no-items').hidden = Boolean(count);
    };
    itemSearch.oninput = applyItems;
    $('#low-only').onchange = applyItems;
  }
  const search = $('#table-search');
  const filter = $('#status-filter');
  const venue = $('#facility-filter');
  const pay = $('#pay-filter');
  if (pay) pay.onchange = apply;
  if (venue) venue.onchange = apply;
  function apply() {
    let matches = 0,
      pending = 0,
      tests = 0;
    document.querySelectorAll('tbody tr').forEach((row) => {
      row.hidden =
        !Array.from(row.cells)
          .filter((cell) => !cell.querySelector('select'))
          .some((cell) =>
            cell.textContent.toLowerCase().includes(search.value.trim().toLowerCase())
          ) ||
        Boolean(venue?.value && row.dataset.facility !== venue.value) ||
        Boolean(
          filter?.value &&
          (row.dataset.status ?? row.querySelector('[data-event-status]')?.textContent) !==
            filter.value
        ) ||
        Boolean(
          pay &&
          pay.value !== 'All payments' &&
          row.querySelector('[data-payment-status]')?.textContent !== pay.value
        );
      if (!row.hidden) {
        matches++;
        if (row.dataset.training === 'true') tests++;
        else if (row.dataset.status === 'Pending') pending++;
      }
    });
    if ($('#booking-count'))
      $('#booking-count').textContent =
        `${countLabel(matches - tests, 'booking')} · ${pending} pending` +
        (tests ? ` · ${tests} test` : '');
    paginate();
    if ($('#no-results')) $('#no-results').hidden = matches > 0;
  }
  if ($('#booking-count')) apply();
  else if (state.view !== 'reports') paginate();
  if (search) search.oninput = apply;
  if (filter) filter.onchange = apply;
}

function adminPanel() {
  const members = state.employees.length
    ? state.employees
        .map(
          (employee) =>
            `<div class="member-row"><span class="avatar" data-portrait="${employee.userId}">${escapeHtml(
              employee.name
                .split(' ')
                .map((part) => part[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()
            )}</span><div><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(accountLabel(employee.email))}${employee.userId === state.user?.id ? ' · You' : ''}</small></div><select ${employee.userId === state.user.id || !employee.active ? 'disabled' : ''} data-edit-employee="${employee.id}" aria-label="${escapeHtml(employee.name)} role"><option value="employee" ${employee.role === 'employee' ? 'selected' : ''}>Employee</option><option value="admin" ${employee.role === 'admin' ? 'selected' : ''}>Admin</option></select><div class="staff-ops">${wf.accessButton(employee)}<small>${employee.active ? 'Active' : 'Inactive'} · ${state.logins.find((l) => l.uid === employee.userId)?.last_login ? timestamp(state.logins.find((l) => l.uid === employee.userId).last_login) : 'No login yet'}</small><div class="ops">${employee.role === 'employee' ? action('access', employee.active ? 'Deactivate' : 'Activate', employee.userId) + (employee.active ? action('reset', 'Reset password', employee.userId, 'ghost') : '') : ''}</div></div></div>`
        )
        .join('')
    : '<div class="empty">No employee records yet.</div>';
  return `<div class="page-intro"><div><h2>Staff access</h2><p class="muted">Add staff or change their roles.</p></div><button class="btn btn-primary" data-action="add-employee">+ Add employee</button></div><section class="panel"><div class="panel-head"><h2>Team members</h2><span class="muted">${state.employees.length} members</span></div><div class="member-list">${members}</div></section><p class="muted">Deactivation blocks park access and preserves booking and payment history.</p>`;
}

let revision = 0;
let channel, updateTimer;
const admin = () => state.role === 'admin';
async function allRows(table, order = 'id') {
  const data = [];
  for (let offset = 0; ; offset += 500) {
    let query = supabase
      .from(table)
      .select('*')
      .order(order, { ascending: table !== 'activity' });
    if (table === 'bookings') query = query.order('starts');
    if (order !== 'id' && table !== 'venues') query = query.order('id');
    const page = await query.range(offset, offset + 499);
    if (page.error) return page;
    data.push(...page.data);
    if (page.data.length < 500) return { data };
  }
}
async function loadCloudData(background = false) {
  const user = state.user,
    ticket = ++revision;
  if (!user) return;
  const sources = {
    overview: [],
    bookings: ['rental_date', normalizeBooking],
    customers: ['full_name', normalizeCustomer],
    equipment: ['name', normalizeEquipment],
    receipts: ['recorded'],
    closures: ['starts'],
    venues: ['name'],
    ...(admin()
      ? { employees: ['full_name', normalizeEmployee], activity: ['id'], logins: [] }
      : {})
  };
  syncLabel('Syncing…');
  const entries = await Promise.all(
    Object.entries(sources).map(async ([name, [order, map]]) => {
      try {
        const { data, error } =
          name === 'overview'
            ? await supabase.rpc('park_overview')
            : name === 'logins'
              ? await supabase.rpc('staff_logins')
              : await allRows(name, order);
        return [name, error ? null : map ? data.map(map) : data];
      } catch {
        return [name, null];
      }
    })
  );
  if (ticket !== revision || user !== state.user || (background && $('#app-dialog').open))
    return false;
  const booked = entries.find(([k]) => k === 'bookings')?.[1];
  const contacts = entries.find(([k]) => k === 'customers')?.[1];
  for (const b of booked || [])
    if (!b.contact) b.contact = contacts?.find((c) => c.id === b.customerId)?.phone || '';
  const failed = entries.filter(([, data]) => !data).map(([name]) => name);
  let changed = JSON.stringify(failed) !== JSON.stringify(state.failed);
  state.failed = failed;
  syncLabel(failed.length ? 'Sync failed' : 'Synced', !!failed.length);
  for (const [key, value] of entries) {
    if (!value && background) continue;
    changed ||= JSON.stringify(state[key]) !== JSON.stringify(value);
    state[key] = value || [];
  }
  return changed;
}
function syncNavigation() {
  $('#account-role').textContent = admin() ? 'Administrator' : 'Employee';
  document.querySelectorAll('.admin-only').forEach((el) => (el.hidden = !admin()));
}
function subscribe() {
  clearTimeout(updateTimer);
  if (channel) supabase.removeChannel(channel);
  channel = supabase
    .channel('park-' + crypto.randomUUID())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'park_signal' }, () => {
      clearTimeout(updateTimer);
      updateTimer = setTimeout(() => refreshTeam(), 350);
    })
    .subscribe();
}
async function checkMember() {
  const user = state.user;
  const { data, error } = await supabase.rpc('park_member');
  if (state.user !== user) return false;
  if (error && state.authenticated) {
    if (!$('#app-dialog').open && !state.failed.includes('connection')) {
      state.failed.push('connection');
      render();
    }
    syncLabel('Offline', true);
    if (!document.hidden) showToast('Unable to sync. Check your connection.');
    return false;
  }
  if (error || !data) {
    showAuth();
    showToast(
      error
        ? 'Unable to verify your access. Sign in again.'
        : 'Park access is inactive. Contact your admin.'
    );
    await supabase.auth.signOut({ scope: 'local' });
    return false;
  }
  return true;
}

let refreshing = false;
async function refreshTeam(manual = false) {
  if (refreshing || !state.authenticated || document.hidden) return;
  if ($('#app-dialog').open) {
    await checkMember();
    return;
  }
  refreshing = true;
  const button = $('#refresh');
  button.disabled = true;
  try {
    if (!(await checkMember())) return;
    const user = state.user;
    const profile = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (user !== state.user || $('#app-dialog').open) return;
    const role = profile.data?.role === 'admin' ? 'admin' : 'employee';
    const roleChanged = !profile.error && role !== state.role;
    if (roleChanged) {
      state.role = role;
      state.employees = [];
      state.activity = [];
      state.logins = [];
      kind = 'Bookings';
      syncNavigation();
      render();
    }
    const changed = await loadCloudData(true);
    if (!state.authenticated) return;
    if (changed) {
      const draft = $('#reconcile')?.dataset.dirty ? new FormData($('#reconcile')) : null;
      const lowOnly = $('#low-only')?.checked;
      const focused = document.activeElement.id;
      const filters = [
        '#item-search',
        '#table-search',
        '#facility-filter',
        '#status-filter',
        '#pay-filter'
      ].map((id) => [id, $(id)?.value]);
      render();
      if (draft && $('#reconcile')) {
        for (const [name, value] of draft) $('#reconcile').elements[name].value = value;
        $('#reconcile').oninput();
      }
      for (const [id, value] of filters) if (value !== undefined && $(id)) $(id).value = value;
      $('#table-search')?.oninput();
      if ($('#low-only')) {
        $('#low-only').checked = lowOnly;
        $('#item-search').oninput();
      }
      if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    }
    if (manual)
      showToast(
        profile.error || state.failed.length
          ? 'Some records could not load'
          : 'Team records refreshed'
      );
  } finally {
    button.disabled = false;
    refreshing = false;
  }
}
$('#refresh').onclick = () => refreshTeam(true);
setInterval(() => refreshTeam(), 30000);
document.addEventListener('visibilitychange', () => refreshTeam());
let stopIdle;
function startIdle(fresh = false) {
  stopIdle?.();
  stopIdle = monitorIdle(
    state.user,
    async () => {
      showAuth();
      showToast('Signed out after inactivity. Please sign in again.');
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        showToast('Reconnect to finish signing out.');
      }
    },
    fresh
  );
}
async function showApp(fresh = false) {
  const factors =
    state.user?.factors?.filter((f) => f.factor_type === 'totp' && f.status === 'verified') || [];
  if (factors.length) {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || data.currentLevel !== 'aal2') {
      const pending = state.user;
      const modal = $('#app-dialog');
      modal.innerHTML = `<form class="dialog-form"><h2 id="dialog-title">Verify sign-in</h2>${field('Authenticator code', 'code', 'text', '', 'required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"')}<div role="alert" hidden></div><button class="btn btn-primary">Verify</button><button class="btn btn-secondary" type="button" data-close-dialog>Cancel</button></form>`;
      let verified = false;
      modal.onclose = () => {
        if (!verified && state.user === pending) {
          showAuth();
          supabase.auth.signOut({ scope: 'local' });
        }
      };
      modal.querySelector('form').onsubmit = async (e) => {
        e.preventDefault();
        const submit = e.currentTarget.querySelector('button');
        submit.disabled = true;
        const { error } = await supabase.auth.mfa.challengeAndVerify({
          factorId: factors[0].id,
          code: e.target.elements.code.value
        });
        if (error) {
          submit.disabled = false;
          const alert = modal.querySelector('[role=alert]');
          alert.hidden = false;
          alert.textContent = 'Check the six-digit code and try again.';
          return;
        }
        if (state.user !== pending) return;
        verified = true;
        modal.close();
        await applyProfileRole(pending);
        await showApp(true);
      };
      modal.showModal();
      return;
    }
  }
  if (!(await checkMember())) return;
  startIdle(fresh || linkLogin);
  if (!state.user) return;
  state.view = linkLogin ? 'settings' : 'dashboard';
  applyTheme(state.user.user_metadata?.dark_mode === true);
  syncNavigation();
  $('#main-content').textContent = 'Loading…';
  $('#auth-screen').hidden = true;
  $('#sidebar').hidden = false;
  $('.app-shell').hidden = false;
  $('#sign-out').hidden = false;
  $('#workspace-user').textContent = accountLabel(state.user?.email) || 'Maybunga Rainforest Park';
  await loadCloudData();
  if (!state.user) return;
  state.authenticated = true;
  subscribe();
  render();
  if (!state.failed.length && location.hash.startsWith('#verify=')) {
    const booking = getBooking(location.hash.slice(8));
    history.replaceState(null, '', location.pathname);
    if (booking) await info(booking);
    else showToast('No matching reservation.');
  }
}
function showAuth() {
  stopIdle?.();
  stopIdle = null;
  $('#confirm-dialog').close();
  state.failed = [];
  state.overview = null;
  applyTheme(false);
  closeMenu();
  $('#app-dialog').close();
  $('#main-content').replaceChildren();
  clearTimeout(updateTimer);
  if (channel) supabase.removeChannel(channel);
  channel = null;
  state.activity = [];
  state.logins = [];
  state.receipts = [];
  state.closures = [];
  state.venues = [];
  kind = 'Bookings';
  eventPeriod = { mode: 'All dates', date: parkToday() };
  cashPeriod = { mode: 'Month', date: parkToday() };
  archive = false;
  archivedContacts = false;
  dashboardList = 'upcoming';
  cashier = {};
  state.role = 'employee';
  syncNavigation();
  $('#workspace-user').textContent = '';
  state.employees = [];
  state.bookings = [];
  state.customers = [];
  state.equipment = [];
  calendarFacility = '';
  selectedDay = parkToday();
  state.user = null;
  state.view = 'dashboard';
  $('#login-form').reset();
  $('#login-password').type = 'password';
  state.authenticated = false;
  $('#app-dialog').replaceChildren();
  $('#app-dialog').onclose = null;
  $('#auth-screen').hidden = false;
  $('#sidebar').hidden = true;
  $('.app-shell').hidden = true;
}
async function applyProfileRole(user) {
  state.user = user;
  if (!supabase || !user) return;
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  state.role = data?.role === 'admin' ? 'admin' : 'employee';
}

function showToast(message) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  $('#toast-region').replaceChildren(node);
  setTimeout(() => node.remove(), 3200);
}
function receiptNumbers(b) {
  const entries = ledger(b.id);
  const numbers = new Set(entries.filter((r) => r.amount > 0 && r.receipt).map((r) => r.receipt));
  if (b.receipt && !entries.some((r) => r.kind === 'Refund' && r.receipt === b.receipt))
    numbers.add(b.receipt);
  return numbers.size ? `<small class="receipt">OR #${esc([...numbers].join(', #'))}</small>` : '';
}
function paymentSummary(booking, withBadge = false) {
  const paid = booking.paidCents;
  const remaining = paid === null ? null : booking.totalCents - paid;
  const label =
    booking.totalCents === 0
      ? 'No charge'
      : paid === null
        ? 'Payment not recorded'
        : remaining === 0
          ? 'Paid in full'
          : peso(remaining / 100) + ' balance';
  return `<span class="payment-summary"><strong>${peso(booking.total)} total</strong>
 ${paid === null ? '' : `<small>${peso(paid / 100)} paid</small>`}
 ${withBadge && (paid === null || !remaining) ? '' : `<small class="${paid !== null && !remaining ? 'settled' : ''}">${label}</small>`}</span>`;
}
function amountField(name, label, value, required = false) {
  return `<label class="field">${label} (₱)<input type="number" inputmode="decimal" name="${name}" min="0" max="21474836.47" step="0.01" value="${value == null ? '' : (value / 100).toFixed(2)}" ${required ? 'required' : ''} placeholder="0.00"></label>`;
}
function receiptField(value = '') {
  return field(
    'Cashier OR number',
    'receipt',
    'text',
    value,
    'maxlength="64" autocomplete="off" spellcheck="false" placeholder="Copy from the cashier’s receipt"'
  );
}
function paymentFields() {
  return `<fieldset class="payments"><legend>Payment details</legend>
 ${amountField('total', 'Booking total', null, true)}
 ${methodField}${receiptField()}
 ${amountField('reservation', 'Reservation payment', null)}
 ${amountField('paid', 'Total paid', null)}
 <small>A cashier OR is required for any payment. Total paid includes the reservation. Leave both payment amounts blank if unverified. Enter 0 if unpaid.</small>
 <div class="payment-preview"><output aria-live="polite"></output><button type="button" class="btn btn-secondary" data-paid>Paid in full</button></div></fieldset>`;
}
function openBooking(booking) {
  if (!wf.can('booking')) return showToast('Your role has view-only booking access.');
  const token = crypto.randomUUID();
  const editing = Boolean(booking);
  const current = booking?.facility;
  const legacy = editing && !venue(current);
  const customerOptions = state.customers
    .filter((c) => !c.archived || c.id === booking?.customerId)
    .map(
      (c) =>
        `<option value="${c.id}" ${booking?.customerId === c.id ? 'selected' : ''}>${escapeHtml([c.name, c.email, c.phone].filter(Boolean).join(' · '))}</option>`
    )
    .join('');
  const customerField = editing
    ? `<label class="field">Customer<select name="customerId"><option value="">Keep current · ${escapeHtml(booking.customer)}</option>${customerOptions}</select></label>`
    : `<label class="field">Customer<select name="customerId"><option value="">New customer</option>${customerOptions}</select></label>
 <fieldset class="new-contact"><label class="field">Customer name<input name="customer" required></label>
 <label class="field">Customer email<input name="customerEmail" type="email"></label>
</fieldset>`;
  dialog(
    editing ? 'Edit booking' : 'New booking',
    `<label class="field">Event name<input name="name" value="${escapeHtml(booking?.name)}" required placeholder="e.g. Community gathering"></label>
 ${legacy ? `<label class="field">Facility<select name="facility"><option value="">Keep current · ${escapeHtml(current || 'Unspecified')}</option>${facilityOptions()}</select></label>` : facilityField(current)}
 ${customerField}
 <label class="field">Event date<input name="date" type="date" required value="${booking?.rawDate || ''}"></label>
 ${scheduleFields(booking)}${detailFields(booking)}
 <details class="booking-extras" ${booking?.hold || booking?.reason ? 'open' : ''}><summary>Hold, repeat or cancel</summary>
 ${field('Pending hold until (Manila)', 'hold', 'datetime-local', booking?.hold ? new Date(Date.parse(booking.hold) + 28800000).toISOString().slice(0, 16) : '')}
 <small>Only unpaid pending bookings expire. Leave blank for no deadline.</small>
 ${field('Cancellation reason', 'reason', 'text', booking?.reason || '', 'maxlength="300"')}
 ${editing ? '' : `<div class="ops">${field('Occurrences', 'occurrences', 'number', 1, 'required min="1" max="12"')}<label class="field">Repeat<select name="interval"><option value="weekly">Weekly</option><option value="daily">Daily</option></select></label></div><small>For a series, record payments individually after saving.</small>${admin() ? '<label class="tick"><input type="checkbox" name="training"> Test transaction · excluded from financial reports</label>' : ''}`}</details>${bookingMoney(booking)}`,
    editing ? 'Save changes' : 'Create booking',
    async (v) => {
      await runOp(
        supabase.rpc('save_park_booking', {
          p: {
            ...bookingPayload(v, booking, token),
            reason: v.reason,
            occurrences: v.occurrences,
            interval: v.interval,
            hold: v.hold ? v.hold + ':00+08:00' : '',
            training: v.training === 'on'
          }
        })
      );
      selectedDay = v.date;
      if (eventPeriod.mode !== 'All dates') eventPeriod.date = v.date;
      calendarFacility = '';
      archive = false;
      return editing
        ? v.date === booking.rawDate
          ? 'Booking updated'
          : 'Rescheduled for ' + formatDate(v.date)
        : 'Booking saved';
    }
  );
  const form = $('#app-dialog form');
  bindSchedule(form, booking);
  const f = form.elements;
  f.status.addEventListener('change', () => {
    if (f.status.value === 'cancelled') {
      form.querySelector('.booking-extras').open = true;
      f.reason.focus();
    }
  });
  if (state.overview.approval && !admin()) {
    if (['confirmed', 'completed'].includes(f.status.value)) {
      f.status.value = 'pending';
      f.status.insertAdjacentHTML(
        'afterend',
        '<small>Saving this edit sends the booking back to Pending for administrator approval.</small>'
      );
    }
    for (const option of f.status.options)
      if (['confirmed', 'completed'].includes(option.value)) option.disabled = true;
  }
  if (!editing && !wf.can('customer')) {
    f.customerId.options[0].disabled = true;
    f.customerId.value = state.customers.find((c) => !c.archived)?.id || '';
    f.customerId.required = true;
    f.customerId.onchange();
  }
  const { total, paid, reservation } = form.elements;
  if (!editing && (!wf.can('payment') || state.overview.closed.includes(parkToday()))) {
    for (const el of [f.paid, f.receipt, f.reservation]) el.readOnly = true;
    form.querySelector('[data-paid]').hidden = true;
    form.querySelector('.payments small').textContent =
      'Save without payment. A cashier can add receipts on an open day.';
  }
  if (editing) {
    form.elements.receipt.readOnly = ledger(booking.id).some((r) => r.amount > 0);
    const showBalance = () =>
      (form.querySelector('output').textContent =
        booking.paidCents === null
          ? 'Payment not recorded'
          : 'Balance ' + amount(Math.round(Number(total.value) * 100) - booking.paidCents));
    total.oninput = showBalance;
    showBalance();
    return;
  }
  const preview = () => {
    const output = form.querySelector('output');
    const full = form.querySelector('[data-paid]');
    full.disabled = !total.value || !total.validity.valid;
    form.elements.receipt.required = Number(paid.value) > 0 || Number(reservation.value) > 0;
    paid.placeholder = reservation.value || '0.00';
    output.classList.remove('invalid');
    if (!total.value) {
      output.textContent = 'Enter a booking total';
      return;
    }
    try {
      const amounts = paymentAmounts(
        { total: total.value, reservation: reservation.value, paid: paid.value },
        true
      );
      output.textContent =
        amounts.total_cents === 0
          ? 'No charge'
          : amounts.paid_cents === null
            ? 'Payment not recorded'
            : `Paid ${peso(amounts.paid_cents / 100)} · Balance ${peso((amounts.total_cents - amounts.paid_cents) / 100)}`;
    } catch (error) {
      output.classList.add('invalid');
      output.textContent = error.message;
    }
  };
  // Follow changes to the deposit until staff enter a separate cumulative payment.
  let followsDeposit = true;
  form.oninput = (event) => {
    if (event.target === paid) followsDeposit = !paid.value;
    if (event.target === reservation && followsDeposit) paid.value = reservation.value;
    preview();
  };
  form.querySelector('[data-paid]').onclick = () => {
    followsDeposit = false;
    paid.value = total.value;
    preview();
  };
  preview();
}
function dialog(title, fields, button, save) {
  const modal = $('#app-dialog');
  modal.scrollTop = 0;
  modal.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escapeHtml(title)}</h2></div><form class="dialog-form">${fields}<div role="alert" hidden></div><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button><button type="submit" class="btn btn-primary">${escapeHtml(button)}</button></div></form>`;
  const form = modal.querySelector('form');
  const status = form.elements.namedItem('status');
  if (status)
    status.onchange = () => {
      status.className = 'status status-editor ' + status.value;
    };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    const alert = form.querySelector('[role=alert]');
    if (submit.disabled) return;
    submit.disabled = true;
    form.querySelector('[data-close-dialog]').disabled = true;
    modal.oncancel = (e) => e.preventDefault();
    alert.hidden = true;
    try {
      const values = Object.fromEntries(new FormData(form));
      for (const field of form.querySelectorAll(
        'input:not([type=password]):not([type=checkbox]):enabled'
      )) {
        values[field.name] = field.value.trim();
        if (field.required && !values[field.name])
          throw Error('Please fill in all required fields.');
      }
      if (values.password) checkPassword(values.password);
      const message = await save(values);
      if (!state.user || !modal.contains(form) || !modal.open) return;
      modal.close();
      showToast(message);
      await loadCloudData();
      render();
    } catch (error) {
      alert.textContent = error.message;
      alert.hidden = false;
      alert.scrollIntoView({ block: 'nearest' });
    } finally {
      submit.disabled = false;
      modal.oncancel = null;
      form.querySelector('[data-close-dialog]').disabled = false;
    }
  };
  modal.onclose = () => {
    for (const input of form.querySelectorAll('input[type=password]')) input.value = '';
  };
  if (!modal.open) modal.showModal();
}
function openEquipment(item, preset = '') {
  dialog(
    item ? 'Edit equipment' : 'Add equipment',
    `
 <label class="field">Equipment name<input name="name" required value="${escapeHtml(item?.name ?? preset)}"></label>
 <label class="field">Stock quantity<input name="stock" type="number" min="0" required value="${item?.stock ?? ''}"></label>${field('Damaged', 'damaged', 'number', item?.damaged || 0, 'min="0" required')}${field('Missing', 'missing', 'number', item?.missing || 0, 'min="0" required')}`,
    'Save equipment',
    async (v) => {
      const values = {
        name: v.name,
        stock: Number(v.stock),
        damaged: Number(v.damaged),
        missing: Number(v.missing)
      };
      const table = supabase.from('equipment');
      const query = item
        ? table
            .update(values)
            .eq('id', item.id)
            .eq('damaged', item.damaged)
            .eq('missing', item.missing)
            .eq('stock', item.stock)
            .eq('name', item.name)
        : table.insert({ ...values, owner_id: state.user.id });
      const { error } = await query.select('id').single();
      if (error) throw error;
      return 'Equipment saved';
    }
  );
}
const staffDomain = '@staff.rave.invalid';
function accountLabel(email) {
  return email?.endsWith(staffDomain) ? email.slice(0, -staffDomain.length) : email;
}
function addEmployee() {
  if (state.role !== 'admin') return;
  dialog(
    'Add employee',
    `<label class="field">Full name<input name="name" required maxlength="90"></label>
 <label class="field">Username<input name="username" required pattern="[a-zA-Z0-9][a-zA-Z0-9_\\x2d]{2,31}" autocomplete="off" autocapitalize="none" maxlength="32"><small>3–32 letters, numbers, underscores or hyphens. Start with a letter or number.</small></label>
 <label class="field">Password<input name="password" type="password" autocomplete="new-password" required minlength="14" placeholder="At least 14 characters"></label>
 <label class="field">Confirm password<input name="repeat" type="password" autocomplete="new-password" required minlength="14"></label>
 <p class="muted">Share the password privately. The employee can change it in Settings.</p>`,
    'Create account',
    async (v) => {
      if (v.password !== v.repeat) throw Error('Passwords do not match.');
      const username = v.username.toLowerCase();
      const { data, error } = await supabase.functions.invoke('invite-employee', {
        body: { name: v.name, username, password: v.password }
      });
      if (error) {
        const detail = await error.context?.json?.().catch(() => null);
        throw Error(detail?.error || detail?.message || error.message);
      }
      if (data?.username !== username) throw Error('Account creation could not be verified.');
      const { data: employee, error: lookupError } = await supabase
        .from('employees')
        .select('active,role')
        .eq('email', username + staffDomain)
        .maybeSingle();
      if (lookupError || !employee?.active || employee.role !== 'employee')
        throw Error(
          'Login created, but staff access could not be verified. Refresh Team members before trying again.'
        );
      return 'Employee account created for ' + username;
    }
  );
}
function settings() {
  return `<section class="panel preferences"><div class="panel-head"><h2>My account</h2></div>
 <div class="setting"><div><strong>Display name</strong><small>${escapeHtml(state.user.user_metadata?.full_name || 'Set your name')}</small></div><button class="btn btn-secondary" id="rename">Edit name</button></div>
 <div class="setting"><div><strong>${escapeHtml(accountLabel(state.user.email))}</strong><small>${state.role === 'admin' ? 'Administrator' : 'Employee'}</small></div></div>
 <div class="setting"><div><strong>Password</strong><small>Keep your sign-in details private.</small></div><button class="btn btn-primary" id="password">Set password</button></div>
 ${admin() ? '<div class="setting"><div><strong>Booking emails</strong><small>Send PDF reservation slips from the park’s Gmail account.</small></div>' + action('mail-settings', 'Manage Gmail') + '</div>' : ''}
 ${wf.settings()}<label class="setting"><span><strong>Sign out after inactivity</strong><small>We’ll warn you one minute before signing out.</small></span><select class="btn btn-secondary" id="idle-minutes">${timeouts.map((n) => `<option value="${n}" ${n === minutesFor(state.user) ? 'selected' : ''}>${n} minutes</option>`).join('')}</select></label>
 <label class="setting switch"><div><strong>Dark mode</strong><small>Use a dark background on this account.</small></div><input id="dark-mode" type="checkbox" role="switch" aria-label="Dark mode" ${state.user.user_metadata?.dark_mode === true ? 'checked' : ''}><span aria-hidden="true"></span></label></section>`;
}
function applyTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
}
async function updateAccount(changes) {
  const { data, error } = await supabase.auth.updateUser(changes);
  if (error) throw error;
  if (!state.user || state.user.id !== data.user.id) throw Error('Please sign in again.');
  state.user = data.user;
  return 'Account updated';
}
function bindSettings() {
  $('#idle-minutes').onchange = async ({ target }) => {
    target.disabled = true;
    try {
      await updateAccount({ data: { idle_minutes: Number(target.value) } });
      if (!state.user) return;
      startIdle(true);
      showToast('Inactivity timeout saved');
    } catch (error) {
      target.value = minutesFor(state.user);
      showToast(error.message);
    } finally {
      target.disabled = false;
    }
  };
  $('#rename').onclick = () =>
    dialog(
      'Edit display name',
      `<label class="field">Display name<input name="name" required maxlength="90" value="${escapeHtml(state.user.user_metadata?.full_name)}"></label>`,
      'Save name',
      (v) => updateAccount({ data: { full_name: v.name } })
    );
  $('#password').onclick = () =>
    dialog(
      'Set password',
      '<label class="field">New password<input name="password" type="password" required autocomplete="new-password" minlength="14" placeholder="At least 14 characters"></label><label class="field">Confirm password<input name="repeat" type="password" autocomplete="new-password" required></label>',
      'Save password',
      (v) => {
        if (v.password !== v.repeat) throw Error('Passwords do not match.');
        return updateAccount({ password: v.password });
      }
    );
  $('#dark-mode').onchange = async ({ target }) => {
    const dark = target.checked;
    target.disabled = true;
    applyTheme(dark);
    try {
      await updateAccount({ data: { dark_mode: dark } });
    } catch (error) {
      target.checked = !dark;
      applyTheme(!dark);
      showToast(error.message);
    } finally {
      target.disabled = false;
    }
  };
}
function openCustomer(c) {
  dialog(
    c ? 'Edit customer' : 'New customer',
    field('Full name', 'name', 'text', c?.name, 'required') +
      field('Email', 'email', 'email', c?.email) +
      field('Phone', 'phone', 'tel', c?.phone),
    'Save customer',
    async (v) => {
      const match = matchingCustomer(state.customers, v, c?.id);
      if (match)
        throw Error(
          match.archived
            ? 'Matching customer is archived. Ask an admin to restore them.'
            : 'Matching customer already in the directory.'
        );
      if (c)
        await runOp(
          supabase
            .from('customers')
            .update({ full_name: v.name, email: v.email, phone: v.phone })
            .eq('id', c.id)
            .select()
            .single()
        );
      else
        await runOp(
          supabase.rpc('save_customer', { p_name: v.name, p_email: v.email, p_phone: v.phone })
        );
      archivedContacts = false;
      return 'Customer saved';
    }
  );
}
function closeMenu() {
  $('#sidebar').classList.remove('open');
  $('#scrim').classList.remove('open');
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
}

$('#today-label').textContent = new Date().toLocaleDateString('en-PH', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  year: 'numeric'
});
$('#menu-toggle').onclick = () => {
  $('#sidebar').classList.toggle('open');
  $('#scrim').classList.toggle('open');
  $('#menu-toggle').setAttribute('aria-expanded', $('#sidebar').classList.contains('open'));
};
$('#scrim').onclick = closeMenu;
document.addEventListener('change', async (event) => {
  const editor = event.target.closest('[data-edit-employee]');
  const status = event.target.closest('[data-booking-status]');
  if (!supabase || (!editor && !status)) return;
  const control = editor || status;
  const original = editor
    ? state.employees.find((e) => e.id === editor.dataset.editEmployee)?.role
    : state.bookings.find((b) => b.id === status.dataset.bookingStatus)?.status.toLowerCase();
  if (!original || control.disabled) return;
  if (
    editor &&
    (state.role !== 'admin' ||
      !window.confirm('Change this account’s access to ' + editor.value + '?'))
  ) {
    editor.value = original;
    return;
  }
  if (status && state.overview.approval && !admin() && status.value === 'confirmed') {
    status.value = original;
    showToast('Ask an administrator to approve this booking.');
    return;
  }
  if (status && status.value === 'completed') {
    const b = getBooking(status.dataset.bookingStatus);
    if (tooEarly(b.rawDate, b.end)) {
      status.value = original;
      showToast('Complete after the scheduled end in Manila.');
      return;
    }
  }
  let reason;
  if (status?.value === 'cancelled') {
    reason = prompt('Reason for cancelling this booking?')?.trim();
    if (!reason) {
      status.value = original;
      return;
    }
  }
  control.disabled = true;
  try {
    const { error } = editor
      ? await supabase.rpc('set_employee_role', {
          p_employee_id: editor.dataset.editEmployee,
          p_role: editor.value
        })
      : await changeBooking(
          state.bookings.find((b) => b.id === status.dataset.bookingStatus),
          { quick: status.value, reason }
        );
    if (error) throw error;
    const restoreFilters = captureBookingFilters();
    await loadCloudData();
    render();
    restoreFilters?.();
    showToast(editor ? 'Employee access updated' : 'Booking status updated');
  } catch (error) {
    control.value = original;
    showToast(error.message);
  } finally {
    control.disabled = false;
  }
});
document.addEventListener('click', async (event) => {
  if (state.view === 'bookings' && event.target.closest('[data-action="new-booking"]'))
    openBooking();
  const details = event.target.closest('[data-details]');
  if (details) {
    const booking = state.bookings.find((b) => b.id === details.dataset.details);
    if (booking) openBooking(booking);
  }
  const basic = event.target.closest('[data-basic]');
  if (basic) openEquipment(null, basic.dataset.basic);
  const facility = event.target.closest('[data-facility-id]');
  if (facility) {
    const booking = state.bookings.find((b) => b.id === facility.dataset.facilityId);
    if (booking) openBooking(booking);
  }
  if (event.target.closest('[data-action="new-equipment"]')) openEquipment();
  if (event.target.closest('[data-action="new-customer"]')) openCustomer();
  if (event.target.closest('[data-close-dialog]')) $('#app-dialog').close();
  if (event.target.closest('[data-action="add-employee"]')) addEmployee();
  if (event.target.closest('[data-action="retry"]')) {
    await refreshTeam(true);
    return;
  }
  const edit = event.target.closest('[data-edit-item]');
  if (edit) openEquipment(state.equipment.find((i) => i.id === edit.dataset.editItem));
  const deleteBooking = event.target.closest('[data-delete-booking]');
  const deleteEquipment = event.target.closest('[data-delete-equipment]');

  if (deleteBooking || deleteEquipment) {
    const table = deleteBooking ? 'booking' : 'equipment';
    if (!window.confirm(`Delete this ${table}? This cannot be undone.`)) return;
    const functionName = deleteBooking ? 'delete_booking' : 'delete_equipment';
    const parameter = deleteBooking
      ? { p_booking_id: deleteBooking.dataset.deleteBooking }
      : { p_equipment_id: deleteEquipment.dataset.deleteEquipment };
    const { error } = await supabase.rpc(functionName, parameter);
    if (error) {
      showToast(error.message);
      return;
    }
    $('#app-dialog').close();
    await loadCloudData();
    render();
    showToast(`${table[0].toUpperCase()}${table.slice(1)} deleted`);
  }
});
// Optional managed verification for projects with Supabase CAPTCHA enabled.
const sitekey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
let widget;
if (sitekey) {
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload = () => {
    widget = window.turnstile.render('#captcha', { sitekey, size: 'flexible' });
  };
  script.onerror = () => showToast('Verification service unavailable. Please reload.');
  document.head.append(script);
}
function captchaToken() {
  return widget != null ? window.turnstile.getResponse(widget) : undefined;
}
function resetCaptcha() {
  if (widget != null) window.turnstile.reset(widget);
}
$('#login-form').onsubmit = async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const login = String(form.get('email') || '').trim();
  const email = login.includes('@') ? login : login.toLowerCase() + staffDomain;
  const password = String(form.get('password') || '');
  if (!supabase) {
    showToast('Add Supabase environment variables to enable sign in');
    return;
  }
  if (sitekey && !captchaToken()) return showToast('Complete verification first.');
  const submit = $('.auth-submit');
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  let data;
  const challenge = $('#login-check');
  try {
    const gate = await runOp(
      supabase.rpc('park_login', {
        ticket: challenge.dataset.ticket || null,
        response: challenge.hidden ? null : Number($('#human-response').value)
      })
    );
    if (gate.blocked) {
      showToast('Too many attempts. Try again in 10 minutes.');
      return;
    }
    if (gate.question) {
      challenge.hidden = false;
      challenge.dataset.ticket = gate.ticket;
      $('#human-label').textContent = 'Sign-in check · ' + gate.question + ' = ?';
      $('#human-response').required = true;
      $('#human-response').value = '';
      $('#human-response').focus();
      return;
    }
    challenge.hidden = true;
    delete challenge.dataset.ticket;
    $('#human-response').required = false;
    const result = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: captchaToken() }
    });
    resetCaptcha();
    await supabase.rpc('park_login', {
      ticket: gate.ticket,
      outcome: result.error ? 'Failed' : 'Success'
    });
    if (result.error) {
      showToast('Sign-in failed. Check your details or try again later.');
      return;
    }
    data = result.data;
  } catch {
    showToast('Could not reach the sign-in service. Check your connection.');
    return;
  } finally {
    submit.disabled = false;
    submit.textContent = 'Sign in';
  }
  linkLogin = false;
  $('#login-password').value = '';
  await applyProfileRole(data.user);
  await showApp(true);
  if (!state.authenticated) return;
  showToast(`${state.role[0].toUpperCase()}${state.role.slice(1)} workspace loaded`);
};
$('#forgot-password').onclick = async (event) => {
  event.preventDefault();
  if (!supabase) {
    showToast('Add Supabase environment variables to enable password reset');
    return;
  }
  const email = $('#login-email').value.trim();
  if (!email.includes('@') || email.toLowerCase().endsWith(staffDomain)) {
    showToast(
      'Email reset requires a real email address. For username accounts, contact your administrator.'
    );
    return;
  }
  if (sitekey && !captchaToken()) return showToast('Complete verification first.');
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    captchaToken: captchaToken(),
    redirectTo: window.location.origin
  });
  resetCaptcha();
  showToast(error ? error.message : 'Password reset email sent');
};
$('#sign-out').onclick = async () => {
  if (supabase) await supabase.auth.signOut();
  showAuth();
};

async function bootstrapAuth() {
  if (!supabase) {
    showAuth();
    return;
  }
  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session && state.user) showAuth();
  });
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    showAuth();
    return;
  }
  await applyProfileRole(data.session.user);
  await showApp();
}

$('#show-password').onchange = (e) =>
  ($('#login-password').type = e.target.checked ? 'text' : 'password');
const paths = {
  payments: 'M2 5h20v14H2zM2 10h20M6 15h4',
  venues: 'M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13zM9 9a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  reports: 'M3 3v18h18M8 17V9m5 8V5m5 12v-6',
  activity: 'M2 12h5l3-8 4 16 3-8h5',
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  equipment: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10',
  bookings: 'M5 4h14v17H5zM9 2v4M15 2v4M9 11h6M9 15h4',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  customers: 'M4 21a8 8 0 0 1 16 0M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  admin: 'M12 2l9 4v6q0 6-9 10-9-4-9-10V6zM8 12l3 3 5-6',
  settings: 'M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zM12 14h4v6h-4z'
};
document
  .querySelectorAll('.nav-item')
  .forEach(
    (b) =>
      (b.firstElementChild.innerHTML = `<svg viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="none"><path d="${paths[b.dataset.view]}"/></svg>`)
  );

const esc = escapeHtml;
const action = (key, label, id = '', style = 'secondary') =>
  `<button type="button" class="btn btn-${style}" data-op="${key}" data-id="${esc(id)}">${esc(label)}</button>`;
const getBooking = (id) => state.bookings.find((b) => b.id === id);
const ledger = (id) => state.receipts.filter((r) => r.booking === id);

const onDay = (date) => state.bookings.filter((b) => b.rawDate === date && !b.archived);
const closing = (name, date) => closureFor(state.closures, date, name);
const venue = (name) => state.venues.find((v) => v.name === name);
const isHeld = (name, date, start, end, id) =>
  venue(name)?.single_use &&
  onDay(date).some(
    (b) => b.facility === name && b.id !== id && active(b) && overlaps(b, { start, end })
  );
const capacityLeft = (item, date, start, end, id) =>
  item.stock -
  item.damaged -
  item.missing -
  reserved(
    onDay(date).filter((b) => b.id !== id),
    item.id,
    start,
    end
  );
const amount = (n) => peso(n / 100);
const field = (title, name, type = 'text', value = '', extra = '') =>
  `<label class="field">${esc(title)}<input name="${name}" value="${esc(value)}" type="${type}" ${extra}></label>`;
const choices = (list, selected) =>
  list.map((x) => `<option ${x === selected ? 'selected' : ''}>${esc(x)}</option>`).join('');
const methodField = `<label class="field">Method<select name="method">${choices(['Cash', 'GCash', 'Bank transfer'])}</select></label>`;
const pageIntro = (title, text, buttons = '') =>
  `<div class="page-intro"><div><h2>${esc(title)}</h2><p class="muted">${esc(text)}</p></div><div class="ops">${buttons}</div></div>`;
const empty = (text) => `<p class="empty">${esc(text)}</p>`;
function grid(head, rows) {
  return `<section class="panel table-wrap"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x, i) => `<td data-label="${esc(head[i])}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table>${rows.length ? '' : empty('No records match this view.')}</section>`;
}
function preview(title, html) {
  const modal = $('#app-dialog');
  modal.innerHTML = `<div class="dialog-head ops"><h2 id="dialog-title">${esc(title)}</h2><button class="btn btn-ghost" data-close-dialog>Close</button></div><div class="preview">${html}</div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
async function runOp(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
async function commit(query) {
  await runOp(query);
  $('#app-dialog').close();
  await loadCloudData();
  render();
  showToast('Changes saved');
}
const changeBooking = (b, changes) =>
  supabase.rpc('save_park_booking', { p: { id: b.id, revision: b.revision, ...changes } });
function scheduleFields(b) {
  return `${field('Start time', 'start', 'time', b?.start || '', 'required')}
 ${field('End time', 'end', 'time', b?.end === '24:00' ? '00:00' : b?.end || '', 'required')}
 ${field('Guests', 'guests', 'number', b?.guests || '', 'min="1" ' + (b ? '' : 'required'))}
 ${field('Contact number', 'phone', 'tel', b?.contact || '', 'maxlength="40"')}
 <div class="slot-note"  aria-live="polite">Use 00:00 as the end time for midnight.</div>
 <details class="gear"><summary>Assign equipment (${state.equipment.length})</summary>
 <div class="gear-list">${state.equipment.map((i) => `<label class="field">${esc(i.name)}<small id="free-${i.id}"></small><input name="gear-${i.id}" value="${b?.gear[i.id] || ''}" type="number" min="0" placeholder="0"></label>`).join('') || empty('Set quantities in Equipment first.')}</div></details>`;
}
function bookingMoney(b) {
  if (!b) return paymentFields();
  return `<fieldset class="payments"><legend>Payment details</legend>${amountField('total', 'Booking total', b.totalCents, true)}
 ${receiptField(b.receipt)}
 <small>Reservation ${amount(b.reservationCents)} · ${b.paidCents === null ? 'Payment not recorded' : amount(b.paidCents) + ' net paid'}. An OR number alone does not record a payment. Enter amounts in Payments.</small>
 <output aria-live="polite"></output></fieldset>`;
}
function bindSchedule(form, b) {
  const f = form.elements;
  if (!b)
    f.customerId.onchange = () => {
      const fields = $('.new-contact');
      fields.disabled = fields.hidden = Boolean(f.customerId.value);
      f.phone.value = state.customers.find((c) => c.id === f.customerId.value)?.phone || '';
    };
  else
    f.customerId.onchange = () => {
      f.phone.value = state.customers.find((c) => c.id === f.customerId.value)?.phone || b.contact;
    };
  let suggested = f.total.value;
  f.facility.onchange = () => {
    const price = venue(f.facility.value)?.price;
    if (!b && (!f.total.value || f.total.value === suggested))
      f.total.value = suggested = price == null ? '' : (price / 100).toFixed(2);
    form.dispatchEvent(new Event('input'));
  };
  const refresh = () => {
    const date = f.date.value,
      start = f.start.value,
      end = f.end.value === '00:00' ? '24:00' : f.end.value,
      name = f.facility.value;
    const v = venue(name);
    const conflict =
      ['pending', 'confirmed'].includes(f.status.value) &&
      bookingClosure(
        state.closures,
        date,
        name || b?.facility,
        f.occurrences?.value,
        f.interval?.value
      );
    const blocked = conflict
      ? (conflict.closure.facility || 'Entire park') +
        ' closed on ' +
        formatDate(conflict.date) +
        ' · ' +
        conflict.closure.reason
      : '';
    f.date.setCustomValidity(blocked);
    const left = sharedRemaining(onDay(date), v, start, end, b?.id);
    const moving =
      b && (b.rawDate !== date || b.start !== start || b.end !== end || b.facility !== name);
    const warn =
      blocked ||
      (f.status.value === 'completed' &&
      (moving || b?.status !== 'Completed') &&
      tooEarly(date, end)
        ? 'Complete after the scheduled end in Manila.'
        : end && start >= end
          ? 'End time must be after start time.'
          : !['pending', 'confirmed'].includes(f.status.value)
            ? ''
            : left !== null && (!f.guests.value || Number(f.guests.value) > left)
              ? 'Check the guest count against shared space.'
              : isHeld(name, date, start, end, b?.id)
                ? 'Already reserved for these hours.'
                : v?.capacity && Number(f.guests.value) > v.capacity
                  ? 'Guest count exceeds capacity.'
                  : '');
    const note = form.querySelector('.slot-note');
    note.textContent = [
      warn,
      left !== null ? left + ' shared guest spaces left' : '',
      moving && b.returned ? 'Rescheduling will reserve assigned equipment again.' : '',
      v?.capacity ? 'Capacity ' + v.capacity : '',
      v?.price != null ? 'Standard price ' + amount(v.price) : '',
      '00:00 end means midnight.'
    ]
      .filter(Boolean)
      .join(' · ');
    note.classList.toggle('invalid', !!warn);
    for (const item of state.equipment) {
      const free = capacityLeft(item, date, start, end, b?.id);
      $('#free-' + item.id).textContent = free + ' available';
      f['gear-' + item.id].max = String(Math.max(free, b?.gear[item.id] || 0));
    }
  };
  form.addEventListener('input', refresh);
  refresh();
}
function bookingPayload(v, b, token) {
  if (!b && !v.customerId) {
    const match = matchingCustomer(state.customers, {
      name: v.customer,
      email: v.customerEmail,
      phone: v.phone
    });
    if (match)
      throw Error(
        match.archived
          ? 'Restore the matching customer first.'
          : 'Choose the matching customer from the Customer list.'
      );
  }
  const gear = Object.fromEntries(
    state.equipment.map((i) => [i.id, Number(v['gear-' + i.id])]).filter(([, n]) => n > 0)
  );
  const money = paymentAmounts({ ...v, paid: b ? '0' : v.paid }, true);
  if (
    v.status === 'completed' &&
    (b?.status !== 'Completed' ||
      b.rawDate !== v.date ||
      b.start !== v.start ||
      b.end !== (v.end === '00:00' ? '24:00' : v.end) ||
      b.facility !== v.facility) &&
    tooEarly(v.date, v.end)
  )
    throw Error('Complete after the scheduled end in Manila.');
  if (b && money.total_cents < b.paidCents)
    throw Error('Refund the difference before reducing the total.');
  return {
    ...bookingFields(v),
    id: b?.id,
    revision: b?.revision,
    token,
    gear,
    end: v.end === '00:00' ? '24:00' : v.end,
    total: money.total_cents,
    reservation: money.reservation_cents,
    paid: money.paid_cents
  };
}
function badge(b) {
  const label = paymentState(b, ledger(b.id));
  return `<span data-payment-status class="status ${{ 'Fully paid': 'confirmed', Partial: 'pending', Unpaid: 'cancelled', Refunded: 'refunded' }[label] || 'neutral'}">${label}</span>`;
}
function openMoney(b, refund) {
  const token = crypto.randomUUID();
  const max = refund ? b.paidCents : b.totalCents - (b.paidCents || 0);
  dialog(
    refund ? 'Record refund' : 'Record payment',
    `<strong>${esc(b.reference)} · ${esc(b.customer)}</strong>
 <div>${paymentSummary(b)}</div>${amountField('amount', refund ? 'Refund amount' : 'Amount on this receipt', refund ? max : null, true)}
 ${methodField}${refund ? field('Refund reference', 'receipt', 'text', '', 'maxlength="64"') : receiptField(!ledger(b.id).length ? b.receipt : '')}
 ${!refund && !b.reservationCents && !b.paidCents ? '<label><input type="checkbox" name="deposit"> Reservation payment</label>' : ''}
 <small>${refund ? 'Record only a refund already issued.' : 'Enter only the amount on this receipt. Exclude payments already recorded.'}</small>`,
    'Record',
    async (v) => {
      const cents = paymentAmounts({ total: v.amount }).total_cents;
      if (!cents || cents > max)
        throw Error('Enter an amount above zero and within the available balance.');
      await runOp(
        supabase.rpc('record_money', {
          bid: b.id,
          amount_in: refund ? -cents : cents,
          method_in: v.method,
          receipt_in: v.receipt,
          request_in: token,
          deposit: v.deposit === 'on'
        })
      );
      return refund ? 'Refund recorded' : 'Payment recorded';
    }
  );
  $('#app-dialog [name=receipt]').required = !refund;
}
function payActions(b) {
  if (b.archived || !wf.can('payment') || state.overview.closed.includes(parkToday())) return '';
  const actions = [];
  if (b.status !== 'Cancelled' && b.totalCents > (b.paidCents ?? 0)) {
    actions.push(action('pay', 'Add payment', b.id, 'primary'));
    if (b.paidCents === null && !ledger(b.id).length)
      actions.push(action('unpaid', 'Mark unpaid', b.id));
  }
  if (admin() && b.paidCents > 0) actions.push(action('refund', 'Refund', b.id));
  return actions.join('');
}
function paymentsView() {
  return (
    pageIntro(
      'Payment register',
      'Copy the OR number and amount from the cashier’s receipt. Completing a booking leaves its payment status unchanged.'
    ) +
    (state.overview.closed.includes(parkToday())
      ? '<p class="panel block">Cashier day closed.</p>'
      : '') +
    `<div class="toolbar"><input id="table-search" class="search" placeholder="Search reference, OR or customer" aria-label="Search payments"><select id="status-filter" class="btn btn-secondary" aria-label="Booking status"><option value="">All bookings</option>${choices(bookingStatuses)}</select><select id="pay-filter" aria-label="Payment status" class="btn btn-secondary">${choices(['All payments', 'Not recorded', 'Unpaid', 'Partial', 'Fully paid', 'Refunded', 'No charge'])}</select></div>` +
    grid(
      ['Booking', 'Date', 'Booking status', 'Payment status', 'Amount', 'Actions'],
      state.bookings
        .filter((b) => !b.archived)
        .map((b) => [
          `<strong>${esc(b.customer)}${b.training ? ' · TEST' : ''}</strong>${esc(b.reference)} <small>${esc(b.name)}</small>${receiptNumbers(b)}`,
          b.date,
          `<span data-event-status class="status ${statusClass(b.status)}">${esc(b.status)}</span>`,
          badge(b),
          paymentSummary(b, true),
          `<div class="ops">${payActions(b)}${action('info', 'History', b.id)}</div>`
        ])
    ) +
    '<p id="no-results" class="empty" hidden>No matching payments.</p>'
  );
}
function historyDetails(before, after) {
  const lines = historyLines(before, after, state.equipment);
  if (!lines.length) return '—';
  return `<span class="history-changes">${lines.map((line) => `<span>${esc(line)}</span>`).join('')}</span>`;
}
const mail = bookingMail({
  supabase,
  url: supabaseUrl,
  publicKey: supabaseKey,
  preview,
  action,
  toast: showToast,
  canBook: () => wf.can('booking'),
  session: () => state.user?.id
});
async function info(b) {
  const user = state.user;
  const data = await runOp(supabase.rpc('booking_history', { bid: b.id }));
  if (user !== state.user) return;
  const gear = state.equipment
    .filter((i) => b.gear[i.id])
    .map((i) => i.name + ' × ' + b.gear[i.id])
    .join(', ');
  preview(
    b.reference,
    `<div class="printable slip"><header><img src="/pasig-seal.png" width="52" alt="Pasig seal"><strong>Maybunga Rainforest Park</strong><img src="/pasig.png" width="108" alt="Pasig"></header>
 <h2>${b.training ? 'TEST · ' : ''}Reservation slip · ${esc(b.reference)}</h2><strong>${esc(b.name)} · ${b.status}</strong>
 <p>${esc(b.customer)} · ${esc(b.contact)}<br>${esc(b.facility)} · ${b.guests || '—'} guests<br>${b.date} · ${slot(b)}</p>
 ${gear ? `<p>${esc(gear)} ${b.returned ? ' · Returned' : ''}</p>` : ''}
 ${paymentSummary(b)}<p>Reservation payment ${amount(b.reservationCents)} ${receiptNumbers(b)}</p>
 <h3>Payment history</h3>${
   ledger(b.id)
     .map(
       (r) =>
         `<p>${timestamp(r.recorded)} · ${r.kind} · ${esc(r.method || '—')} · ${r.kind === 'Refund' ? 'Refund ref.' : 'OR'} ${esc(r.receipt || '—')} · ${amount(r.amount)}</p>`
     )
     .join('') || '<p>No transactions recorded</p>'
 }<small>Reservation details only. Keep the official cashier receipt as proof of payment.</small>
 <div class="signatures"><span>Customer signature</span><span>Authorized staff</span></div></div>
 ${!b.training && !b.archived ? '<section class="block" aria-live="polite" data-mail-status>Checking booking email…</section>' : ''}
 ${wf.bookingTools(b)}<div class="ops">${action('print', 'Print slip / Save PDF')}${payActions(b)}
 ${wf.can('booking') && !b.archived ? action('edit', 'Edit', b.id) : ''}
 ${wf.can('inventory') && gear && !b.returned && !b.archived ? action('return', 'Mark returned', b.id) : ''}
 ${wf.can('booking') && ['Completed', 'Cancelled'].includes(b.status) ? action('archive', b.archived ? 'Restore' : 'Archive', b.id) : ''}
 ${b.archived && admin() && !ledger(b.id).length ? deleteButton('booking', b) : ''}</div>
 <p>${esc(b.remarks)}</p><h3>Booking history</h3>${data.map((h) => `<p>${timestamp(h.moment)} · ${esc(h.staff_name || 'System')} · ${esc(h.operation)}<small>${historyDetails(h.old_value, h.new_value)}</small></p>`).join('') || '<p>Predates activity tracking</p>'}`
  );
  void mail.details(b.id);
  const code = $('[data-qr]');
  if (code) {
    $('.slip').prepend(code);
    await wf.qr(b);
  }
}

let eventPeriod = { mode: 'All dates', date: parkToday() },
  cashPeriod = { mode: 'Month', date: parkToday() },
  kind = 'Bookings',
  viewMode = 'Month',
  inventoryDate = parkToday(),
  archive = false;
const daily = () => kind === 'Daily reconciliation';
let cashier = {};
const bookingRange = () => period(eventPeriod.date, eventPeriod.mode);
const ledgerReport = () =>
  ['Daily reconciliation', 'Annual summary', 'Collections', 'Staff transactions'].includes(kind);
const currentPeriod = () => (state.view === 'reports' && ledgerReport() ? cashPeriod : eventPeriod);
const fixedPeriod = () => (daily() ? 'Day' : kind === 'Annual summary' ? 'Year' : '');
function periodControls(scope) {
  const fixed = scope === cashPeriod ? fixedPeriod() : '';
  const mode = fixed || scope.mode;
  return `<select class="btn btn-secondary" id="period" aria-label="Period" ${fixed ? 'disabled' : ''}>${choices(['All dates', 'Day', 'Week', 'Month', 'Year'], mode)}</select>${mode === 'All dates' ? '' : `<input class="search" aria-label="Reporting date" id="report-date" type="date" value="${scope.date}">`}`;
}
function report() {
  const scope = currentPeriod();
  const { start, end } = period(scope.date, fixedPeriod() || scope.mode);
  if (kind === 'Annual summary')
    return {
      title: kind + ' ' + scope.date.slice(0, 4),
      rows: rollup(state, scope.date.slice(0, 4))
    };
  const rows = reportData(kind, start, end, official(state), cashier);
  if (daily()) return { title: kind + ' ' + start, rows };
  return { title: kind + ' · ' + (start ? start + ' to ' + end : 'All dates'), rows };
}
function reportsView() {
  const { rows, title } = report();
  return (
    pageIntro(
      'Park reports',
      ledgerReport()
        ? 'Payments and refunds use Manila payment dates. Undated opening balances are excluded.'
        : kind === 'Facilities'
          ? 'Bookings and payments follow event dates here. Guest counts exclude cancellations. For payment dates, use Collections.'
          : `${countLabel(rows.length - 1, kind === 'Equipment' ? 'item' : 'booking')} · Filtered by event date. Test bookings are excluded.`,
      action('print', 'Print') + action('pdf', 'PDF') + action('excel', 'Excel', '', 'primary')
    ) +
    `<div class="toolbar"><select class="btn btn-secondary" id="report-kind" aria-label="Report">${choices(['Bookings', 'Cancelled', 'Equipment', ...(admin() ? ['Outstanding', 'Archived balances', 'Annual summary', 'Daily reconciliation', 'Collections', 'Facilities', 'Staff transactions'] : [])], kind)}</select>${periodControls(currentPeriod())}</div>
 ${daily() ? `<form id="reconcile" class="panel block"><h3>Compare with cashier totals</h3><p class="muted">Enter gross receipts before refunds and refunds issued. Use 0 if none. Differences show system minus cashier. Export to keep this comparison. Test transactions are excluded.</p><div class="ops">${amountField('gross', 'Cashier receipts', cashier.gross, true)}${amountField('refunds', 'Cashier refunds', cashier.refunds, true)}<button class="btn btn-primary">Compare</button>${state.overview.closed.includes(cashPeriod.date) ? '<strong>Closed</strong>' : rows.slice(-3).every((r) => r.at(-1) === 0) ? action('day-close', 'Close day') : ''}</div></form>` : ''}
 <div class="printable"><div class="report-title"><img width="100" src="/pasig.png" alt="Pasig"><h2>Maybunga Rainforest Park · ${title}</h2></div>
 ${grid(
   rows[0],
   rows
     .slice(1)
     .map((row) =>
       row.map((cell, i) =>
         daily() && i === 5 && typeof cell === 'number'
           ? `<strong class="status ${cell ? 'cancelled' : 'confirmed'}">${amount(Math.round(cell * 100))}</strong>`
           : esc(cell)
       )
     )
 )}<div class="signatures"><span>Prepared by</span><span>Checked by</span></div></div>`
  );
}
function availability(date) {
  return `<div class="availability">${state.venues
    .map((v) => v.name)
    .filter((f) => !calendarFacility || calendarFacility === f)
    .map((f) => {
      const note = closing(f, date);
      const n = onDay(date).filter((b) => active(b) && b.facility === f).length;
      return `<div><strong>${esc(f)}</strong><small>${note ? 'Closed · ' + esc(note.reason) : n ? n + ' reserved slot' + (n === 1 ? '' : 's') : 'Available'}</small></div>`;
    })
    .join('')}</div>`;
}
function venuePage() {
  const rows = bookingsInPeriod(official(state).bookings, bookingRange());
  const { facilities, totals } = facilitySummary(state.venues, rows);
  return (
    pageIntro(
      'Park facilities',
      `${countLabel(totals.count, 'booking')} · ${countLabel(totals.guests, 'guest')} · Guest counts exclude cancellations.`,
      admin() ? action('block', 'Block dates', '', 'primary') : ''
    ) +
    `<div class="toolbar">${periodControls(eventPeriod)}</div>` +
    grid(
      [
        'Facility',
        'Bookings',
        'Guests',
        'Guest limit',
        'Standard price',
        'Use',
        ...(admin() ? ['Actions'] : [])
      ],
      facilities.map((g) => {
        const v = venue(g.name);
        const link =
          g.count && v
            ? `<button class="facility-edit" data-view="bookings" data-venue="${esc(g.name)}" aria-label="View ${countLabel(g.count, 'booking')} for ${esc(g.name)}">${g.count} →</button>`
            : g.count;
        return [
          `<strong>${esc(g.name)}</strong>${closing(g.name, parkToday()) ? '<small>Closed today</small>' : ''}`,
          link + (g.cancelled ? `<small>${g.cancelled} cancelled</small>` : ''),
          g.guests,
          v?.capacity || 'Not set',
          v?.price == null ? 'Not set' : amount(v.price),
          !v
            ? 'Legacy'
            : v.single_use
              ? 'Exclusive'
              : v.occupancy_limit
                ? 'Shared · ' + v.occupancy_limit + ' total'
                : 'Shared',
          ...(admin() ? [v ? action('venue', 'Edit', v.name) : ''] : [])
        ];
      })
    ) +
    `<h2 class="subheading">Park closures</h2>${grid(
      ['Location', 'From', 'Through', 'Reason', ''],
      state.closures.map((c) => [
        esc(c.facility || 'Entire park'),
        c.starts,
        c.ends,
        esc(c.reason),
        admin() ? action('unblock', 'Reopen', c.id) : ''
      ])
    )}`
  );
}
function editVenue(name) {
  const v = venue(name);
  dialog(
    name,
    field('Maximum guests per reservation', 'capacity', 'number', v.capacity, 'min="1"') +
      amountField('price', 'Standard booking price', v.price) +
      field(
        'Combined guest limit for shared use',
        'occupancy',
        'number',
        v.occupancy_limit,
        'min="1"'
      ) +
      `<label><input name="exclusive" type="checkbox" ${v.single_use ? 'checked' : ''}> Exclusive · prevent overlapping reservations</label><small>Leave the combined limit blank for no shared cap. Exclusive use always blocks overlaps.</small>`,
    'Save rules',
    async (values) => {
      await runOp(
        supabase
          .from('venues')
          .update({
            price: values.price ? paymentAmounts({ total: values.price }).total_cents : null,
            capacity: values.capacity || null,
            occupancy_limit: values.occupancy || null,
            single_use: !!values.exclusive
          })
          .eq('name', name)
          .select()
          .single()
      );
      return 'Facility updated';
    }
  );
}
function blockDates(day, facility) {
  dialog(
    'Block bookings',
    `<label class="field">Location<select name="facility"><option value="">Entire park</option>${facilityOptions(facility)}</select></label>` +
      field('From', 'starts', 'date', day, 'required') +
      field('Through', 'ends', 'date', day, 'required') +
      field(
        'Reason (optional)',
        'reason',
        'text',
        '',
        'maxlength="200" placeholder="e.g. Maintenance"'
      ) +
      '<small>Both dates are included. Reschedule or cancel any pending or confirmed bookings first.</small>',
    'Block bookings',
    async (v) => {
      if (v.ends < v.starts) throw Error('Choose an end date on or after the start date.');
      const duplicate = state.closures.find(
        (c) =>
          (!c.facility || c.facility === v.facility) && v.starts <= c.ends && v.ends >= c.starts
      );
      if (duplicate)
        throw Error(
          `${duplicate.facility || 'Entire park'} already blocked for ${closureRange(duplicate)}. Choose non-overlapping dates.`
        );
      const conflict = state.bookings.find(
        (b) =>
          active(b) &&
          (!v.facility || b.facility === v.facility) &&
          b.rawDate >= v.starts &&
          b.rawDate <= v.ends
      );
      if (conflict)
        throw Error(
          `Reschedule or cancel ${conflict.reference} at ${conflict.facility} on ${formatDate(conflict.rawDate)} first.`
        );
      await runOp(
        supabase.from('closures').insert({
          starts: v.starts,
          ends: v.ends,
          reason: v.reason || 'No bookings accepted',
          facility: v.facility || null
        })
      );
      if (state.view === 'calendar') {
        selectedDay = v.starts;
        if (calendarFacility && calendarFacility !== v.facility) calendarFacility = '';
      }
      return 'Bookings blocked';
    }
  );
  const { starts, ends } = $('#app-dialog form').elements;
  ends.min = day;
  starts.onchange = () => {
    if (ends.value === ends.min || ends.value < starts.value) ends.value = starts.value;
    ends.min = starts.value;
  };
}
function activityPage() {
  return (
    pageIntro('Staff activity', 'Changes are recorded automatically in Manila time.') +
    '<input class="search activity-search" id="table-search" placeholder="Search staff or changes" aria-label="Search activity">' +
    grid(
      ['When', 'Staff', 'Action', 'Record', 'Changes'],
      state.activity.map((x) => {
        const row = x.after_data ?? x.before_data ?? {};
        return [
          timestamp(x.at_time),
          esc(x.staff || 'System'),
          esc(x.action) + ' · ' + esc(x.entity),
          esc(
            row.reference ||
              getBooking(row.booking)?.reference ||
              row.name ||
              row.full_name ||
              row.facility ||
              x.subject ||
              '—'
          ),
          historyDetails(x.before_data, x.after_data)
        ];
      })
    )
  );
}
function resetStaff(id) {
  dialog(
    'Reset employee password',
    field(
      'New password',
      'password',
      'password',
      '',
      'required minlength="14" autocomplete="new-password"'
    ) +
      field(
        'Confirm new password',
        'confirm',
        'password',
        '',
        'required minlength="14" autocomplete="new-password"'
      ),
    'Reset password',
    async (v) => {
      if (v.password !== v.confirm) throw Error('Passwords do not match.');
      const { data, error } = await supabase.functions.invoke('invite-employee', {
        body: { reset: id, password: v.password }
      });
      if (error || !data?.reset)
        throw Error(
          'Password reset failed. Confirm the employee is active and use at least 14 characters.'
        );
      return 'Password reset';
    }
  );
}
document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-op]');
  if (!button) return;
  const { op, id } = button.dataset;
  const b = getBooking(id);
  button.disabled = true;
  try {
    if (op.startsWith('mail-')) return await mail.handle(op, id);
    if (op === 'dashboard-list') {
      dashboardList = id;
      render();
      $('.booking-filters [aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    if (op === 'contacts-toggle') {
      archivedContacts = !archivedContacts;
      render();
    }
    if (op.startsWith('customer-')) {
      const c = state.customers.find((x) => x.id === id);
      if (!c) return;
      if (op === 'customer-history') customerHistory(c);
      if (op === 'customer-edit') openCustomer(c);
      if (
        op === 'customer-archive' &&
        admin() &&
        window.confirm(
          (c.archived ? 'Restore ' : 'Archive ') +
            c.name +
            '? Booking value will update. All reservations and receipts will remain.'
        )
      )
        await commit(supabase.rpc('set_customer_archive', { cid: c.id, hide: !c.archived }));
    }
    if (op.startsWith('wf-')) await wf.handle(op, id);
    if (
      op === 'day-close' &&
      confirm(
        'Finalize ' +
          cashPeriod.date +
          '? This locks that day against further payments and refunds.'
      )
    )
      await commit(
        supabase.rpc('park_action', { cmd: 'close', p: { due: cashPeriod.date, ...cashier } })
      );
    if (op === 'info') await info(b);
    if (op === 'edit') openBooking(b);
    if (
      op === 'unpaid' &&
      window.confirm(
        `Confirm that no payment has been received for ${b.reference}? No receipt will be created.`
      )
    )
      await commit(changeBooking(b, { markUnpaid: true }));
    if (['pay', 'refund'].includes(op)) openMoney(b, op === 'refund');
    if (op === 'print') {
      await Promise.allSettled(
        [...document.querySelectorAll('.printable img')].map((img) => img.decode())
      );
      if (state.authenticated) window.print();
    }
    if (['pdf', 'excel'].includes(op)) {
      const { title, rows } = report();
      const { downloadReport } = await import('./export.js');
      await downloadReport(op, title, rows);
    }
    if (op === 'venue') editVenue(id);
    if (op === 'block' && admin()) blockDates(id || parkToday(), id ? calendarFacility : '');
    if (op === 'reset') resetStaff(id);
    if (op === 'access') {
      const target = state.employees.find((e) => e.userId === id);
      if (window.confirm((target.active ? 'Deactivate ' : 'Activate ') + target.name + '?'))
        await commit(supabase.rpc('staff_state', { target: id, enabled: !target.active }));
    }
    if (op === 'unblock' && admin()) {
      const c = state.closures.find((item) => item.id === id);
      if (
        c &&
        window.confirm(
          `Remove the booking block for ${c.facility || 'the entire park'} on ${closureRange(c)}? Other blocks will remain in effect.`
        )
      )
        await commit(supabase.from('closures').delete().eq('id', id).select('id').single());
    }
    if (
      op === 'archive' &&
      !b.archived &&
      unresolved(b) &&
      !window.confirm(
        'Payment needs review. Archive this booking and move it to Archived balances?'
      )
    )
      return;
    if (op === 'archive') await commit(changeBooking(b, { archived: !b.archived }));
    if (
      op === 'return' &&
      window.confirm(
        'Mark all assigned items returned? Record any missing or damaged units in Equipment.'
      )
    )
      await commit(changeBooking(b, { return: true }));
    if (op === 'archive-list') {
      archive = !archive;
      render();
    }
    if (op === 'mode') {
      viewMode = id;
      render();
    }
  } catch (error) {
    showToast(error.message);
    if ($('#app-dialog').open)
      $('#app-dialog').insertAdjacentHTML(
        'afterbegin',
        `<p role="alert">${esc(error.message)}</p>`
      );
  } finally {
    button.disabled = false;
  }
});
function bindOps() {
  const compare = $('#reconcile');
  if (compare) {
    compare.onsubmit = (event) => {
      event.preventDefault();
      cashier = Object.fromEntries(
        [...new FormData(compare)].map(([key, total]) => [
          key,
          paymentAmounts({ total }).total_cents
        ])
      );
      render();
      showToast(
        report()
          .rows.slice(-3)
          .every((row) => row.at(-1) === 0)
          ? 'Cashier totals match'
          : 'Review the differences below'
      );
    };
    compare.oninput = () => {
      compare.dataset.dirty = 'true';
      document
        .querySelectorAll(
          '[data-op="day-close"],[data-op="print"],[data-op="pdf"],[data-op="excel"]'
        )
        .forEach((el) => (el.disabled = true));
      $('.printable').hidden = true;
    };
  }
  for (const [id, fn] of Object.entries({
    'report-kind': (v) => (kind = v),
    period: (v) => (currentPeriod().mode = v),
    'report-date': (v) => {
      cashier = {};
      currentPeriod().date = v;
    },
    'inventory-day': (v) => (inventoryDate = v),
    'jump-date': (v) => (selectedDay = v)
  })) {
    const el = $('#' + id);
    if (el)
      el.onchange = () => {
        if (el.value) {
          const restoreFilters = captureBookingFilters();
          fn(el.value);
          render();
          restoreFilters?.();
        }
      };
  }
  document
    .querySelectorAll('[data-navgroup]')
    .forEach((n) => (n.hidden = n.dataset.navgroup === 'admin' && !admin()));
}
function paginate() {
  const table = $('main tbody');
  if (!table) return;
  const visible = Array.from(table.rows).filter((row) => !row.hidden);
  const prior = $('#pager');
  prior?.remove();
  if (visible.length <= 20) return;
  const box = document.createElement('div');
  box.id = 'pager';
  box.className = 'ops pager';
  table.closest('section').after(box);
  let page = 0;
  const draw = () => {
    visible.forEach((row, i) => (row.hidden = Math.floor(i / 20) !== page));
    box.innerHTML = `<button class="btn btn-secondary" ${page ? '' : 'disabled'}>Previous</button> <span>${page + 1} / ${Math.ceil(visible.length / 20)} · ${visible.length} records</span><button class="btn btn-secondary" ${(page + 1) * 20 >= visible.length ? 'disabled' : ''}>Next</button>`;
    box.firstElementChild.onclick = () => {
      page--;
      draw();
    };
    box.lastElementChild.onclick = () => {
      page++;
      draw();
    };
  };
  draw();
}

const wf = createWorkflows({
  state,
  db: supabase,
  action,
  field,
  dialog,
  preview,
  commit,
  runOp,
  admin,
  amount,
  updateAccount,
  showToast,
  changeBooking
});
function syncLabel(label, error = false) {
  const indicator = $('#sync-state');
  indicator.textContent = label;
  indicator.classList.toggle('failed', error);
}
window.addEventListener('offline', () => syncLabel('Offline', true));
window.addEventListener('online', () => refreshTeam(true));
bootstrapAuth();
