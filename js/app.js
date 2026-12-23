import { paymentAmounts } from './payments.js';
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
  customers: []
};

const peso = (value) => `₱${value.toLocaleString('en-PH')}`;
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>'"]/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]
  );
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
  ownerId: booking.owner_id,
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
  stock: item.stock
});
const normalizeEmployee = (employee) => ({
  id: employee.id,
  userId: employee.user_id,
  name: employee.full_name,
  email: employee.email,
  role: employee.role
});
const normalizeCustomer = (customer) => ({
  id: customer.id,
  ownerId: customer.owner_id,
  name: customer.full_name,
  email: customer.email || '',
  phone: customer.phone || ''
});

function statusClass(status) {
  return status.toLowerCase();
}
function bookingRows(items) {
  return items
    .map(
      (booking) => `<button class="booking-row" data-view="calendar" data-jump="${booking.rawDate}">
    <div><p class="booking-name">${escapeHtml(booking.name)}</p><p class="booking-sub">${escapeHtml(booking.customer)} · ${escapeHtml(booking.facility || 'Unspecified')}</p></div>
    <div class="booking-sub">${escapeHtml(booking.date)}</div>
    <span class="status ${statusClass(booking.status)}">${booking.status}</span>
    <div class="amount">${peso(booking.total)}<small>total</small></div>
  </button>`
    )
    .join('');
}

function metric(title, value, note, view) {
  return `<button class="stat-card" data-view="${view}"><span class="stat-top">${title} <span aria-hidden="true">↗</span></span><strong class="stat-value">${value}</strong><span class="stat-note">${note}</span></button>`;
}
function dashboard() {
  const today = parkToday();
  const upcoming = state.bookings.filter(
    (b) => b.rawDate >= today && ['Pending', 'Confirmed'].includes(b.status)
  );
  const pending = upcoming.filter((b) => b.status === 'Pending').length;
  const amount = state.bookings
    .filter((b) => ['Confirmed', 'Completed'].includes(b.status))
    .reduce((sum, b) => sum + b.total, 0);
  const low = state.equipment.filter((i) => i.stock <= 2).sort((a, b) => a.stock - b.stock);
  const name = String(state.user.user_metadata?.full_name || '')
    .trim()
    .split(' ')[0];
  return `<div class="page-intro park-intro"><div><h2>Welcome back${name ? ', ' + escapeHtml(name) : ''}</h2><p class="muted">${upcoming.filter((b) => b.rawDate === today).length} scheduled today · ${pending} awaiting confirmation</p></div><img class="pasig-banner" src="/pasig.png" width="360" height="133" alt="Lungsod ng Pasig — Umaagos ang Pag-asa"></div>
 <section class="stats-grid" aria-label="Rental overview">
 ${metric('Upcoming bookings', upcoming.length, 'From today onward', 'bookings')}
 ${metric('Booking value', peso(amount), 'Confirmed and completed', 'bookings')}
 ${metric('Equipment', state.equipment.length, low.length + ' low or out of stock', 'equipment')}
 ${metric('Customers', state.customers.length, 'Customer directory', 'customers')}
 </section>
 <div class="dashboard-grid"><section class="panel"><div class="panel-head"><h2>Upcoming bookings</h2><a href="#" data-view="calendar">Calendar →</a></div>
 <div class="booking-list">${bookingRows(upcoming.slice(0, 6)) || '<div class="empty">No upcoming bookings.</div>'}</div></section>
 <section class="panel"><div class="panel-head"><h2>Stock alerts</h2><a href="#" data-view="equipment">Inventory →</a></div>
 <div class="booking-list">${
   low
     .slice(0, 6)
     .map(
       (i) =>
         `<button class="stock-line" data-edit-item="${i.id}"><strong>${escapeHtml(i.name)}</strong><span class="status ${i.stock ? 'pending' : 'cancelled'}">${i.stock} left</span></button>`
     )
     .join('') ||
   '<div class="empty">' +
     (state.equipment.length ? 'All items have more than two units.' : 'No equipment yet.') +
     '</div>'
 }</div></section></div>`;
}

const facilities = [
  'Rizal Pavilion',
  'Senior Citizen Park',
  'Amphitheater',
  'Boating Lagoon',
  'Cardio Area',
  'Pet Park',
  'Heritage Park',
  'New Kiddie Pool',
  'Round Pool'
];
const basics = ['Tables', 'Chairs'];
function facilityOptions(selected) {
  return facilities
    .map((name) => `<option ${selected === name ? 'selected' : ''}>${name}</option>`)
    .join('');
}
function facilityField(selected) {
  return `<label class="field">Facility<select name="facility" required><option value="">Select a facility</option>${facilityOptions(selected)}</select></label>`;
}
function deleteButton(type, row) {
  if (state.role !== 'admin' && row.ownerId !== state.user.id) return '';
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
  return `<section class="panel inventory"><div class="panel-head"><h2>Equipment <small>(${state.equipment.length})</small></h2><button class="btn btn-secondary" data-action="new-equipment">+ Add item</button></div>
 <div class="inventory-tools"><input class="search" type="search" aria-label="Search equipment" placeholder="Search equipment…" id="item-search"><label><input id="low-only" type="checkbox">Low stock (2 or fewer)</label></div><p class="empty" id="no-items" hidden>No matching items.</p>
 <ul>${rows
   .map(
     (item) =>
       `<li data-stock="${item.stock ?? ''}"><strong>${escapeHtml(item.name)}</strong>${
         item.id
           ? `
 <span>${item.stock} ${item.stock === 1 ? 'unit' : 'units'}</span>
 <button class="btn btn-ghost" data-edit-item="${item.id}" aria-label="Edit ${escapeHtml(item.name)}">Edit</button>
 ${deleteButton('equipment', item)}`
           : `<button class="btn btn-secondary" data-basic="${item.name}">Set quantity</button>`
       }</li>`
   )
   .join('')}</ul></section>`;
}
const bookingStatuses = ['Pending', 'Confirmed', 'Completed', 'Cancelled'];
function detailFields(booking) {
  return `<label class="field">Status<select class="status status-editor ${statusClass(booking?.status || 'Pending')}" name="status">${bookingStatuses.map((value) => `<option value="${value.toLowerCase()}" ${value === (booking?.status || 'Pending') ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
 <label class="field">Remarks (optional)<textarea name="remarks" rows="3" maxlength="1500" placeholder="Setup instructions, special requests or payment notes">${escapeHtml(booking?.remarks || '')}</textarea></label>`;
}
function listView(type) {
  if (type === 'equipment') return equipmentList();
  const options = bookingStatuses;
  const rows = state.bookings
    .map(
      (i) => `<tr data-status="${i.status}" data-facility="${escapeHtml(i.facility)}">
 <td><strong>${escapeHtml(i.name)}</strong><small>${escapeHtml(i.customer)}</small>${i.receipt ? `<small class="receipt">OR #${escapeHtml(i.receipt)}</small>` : ''}${i.remarks ? `<small class="remarks">${escapeHtml(i.remarks)}</small>` : ''}</td>
 <td><button class="facility-edit" data-facility-id="${i.id}" aria-label="Edit facility for ${escapeHtml(i.name)}">${escapeHtml(i.facility || 'Unspecified')}</button></td>
 <td>${i.date}</td><td>${paymentSummary(i)}</td><td><select class="status status-editor ${statusClass(i.status)}" data-booking-status="${i.id}" aria-label="Status for ${escapeHtml(i.name)}">${options.map((option) => `<option value="${option.toLowerCase()}" ${option === i.status ? 'selected' : ''}>${option}</option>`).join('')}</select></td>
 <td><button class="btn btn-ghost" data-details="${i.id}">Edit</button> ${deleteButton('booking', i)}</td></tr>`
    )
    .join('');
  return `<div class="page-intro"><div><h2>Facility bookings</h2><p class="muted">${state.bookings.length} bookings · ${state.bookings.filter((b) => b.status === 'Pending').length} pending</p></div>
 <button class="btn btn-primary" data-action="new-booking">+ New booking</button></div>
 <div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search events, customers, OR numbers or remarks…" aria-label="Search bookings">
 <select class="btn btn-secondary" id="facility-filter" aria-label="Filter facility"><option value="">All facilities</option>${facilityOptions()}</select>
 <select class="btn btn-secondary" id="status-filter" aria-label="Filter status"><option value="">All statuses</option>${options.map((o) => '<option>' + o + '</option>').join('')}</select></div>
 <section class="panel table-wrap"><table><thead><tr><th>Event / Customer</th><th>Facility</th><th>Date</th><th>Payment</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table><div class="empty" id="no-results" ${rows ? 'hidden' : ''}>${rows ? 'No matching bookings.' : 'No bookings yet.'}</div></section>`;
}

function customerView() {
  const rows = state.customers
    .map(
      (customer) =>
        `<tr><td><strong>${escapeHtml(customer.name)}</strong><small>${escapeHtml(customer.email || 'No email')}</small></td><td>${escapeHtml(customer.phone || '—')}</td><td>${state.bookings.filter((booking) => booking.customerId === customer.id).length} bookings</td><td>${deleteButton('customer', customer)}</td></tr>`
    )
    .join('');
  return `<div class="page-intro"><div><h2>Customer directory</h2><p class="muted">${state.customers.length} contacts shared with the park team</p></div><button class="btn btn-primary" data-action="new-customer">+ New customer</button></div><div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search customers…" aria-label="Search customers"></div><section class="panel table-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Bookings</th><th>Actions</th></tr></thead><tbody>${rows || '<tr><td colspan="4"><div class="empty">No customers yet. Add one or create a booking.</div></td></tr>'}</tbody></table></section>`;
}

let selectedDay = parkToday();
let calendarFacility = '';
function calendarView() {
  const { prefix, label, cells } = monthDays(selectedDay);
  const today = parkToday();
  const events = state.bookings.filter(
    (b) => b.rawDate.startsWith(prefix) && (!calendarFacility || b.facility === calendarFacility)
  );
  const selected = events.filter((b) => b.rawDate === selectedDay);
  const days = cells
    .map((date) => {
      if (!date) return '<span class="blank-day" aria-hidden="true"></span>';
      const rows = events.filter((b) => b.rawDate === date);
      return `<button class="day" data-day="${date}" aria-label="${formatLongDate(date)}, ${rows.length} bookings" aria-pressed="${date === selectedDay}" ${date === today ? 'aria-current="date"' : ''}>
 <span class="day-num">${Number(date.slice(-2))}</span>
 ${rows
   .slice(0, 2)
   .map(
     (b) =>
       `<span class="day-event ${statusClass(b.status)}"><i></i><span>${escapeHtml(b.facility || b.name)}</span></span>`
   )
   .join('')}
 ${rows.length > 2 ? `<small>+${rows.length - 2}</small>` : ''}</button>`;
    })
    .join('');
  return `<div class="month-tools"><div><h2 aria-live="polite">${label}</h2><span>${events.length} booking${events.length === 1 ? '' : 's'} this month</span></div>
 <select id="cal-filter" class="btn btn-secondary" aria-label="Calendar facility"><option value="">All facilities</option>${facilityOptions(calendarFacility)}</select>
 <div class="month-buttons"><button class="btn btn-secondary" aria-label="Previous month" data-step="-1">‹</button><button class="btn btn-secondary" data-step="0">Today</button><button class="btn btn-secondary" aria-label="Next month" data-step="1">›</button></div></div>
 <div class="schedule"><section class="panel" aria-label="${label}"><div class="month-grid">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => '<span class="weekday">' + d + '</span>').join('')}${days}</div>
 <div class="key">${bookingStatuses.map((s) => `<span class="${statusClass(s)}"><i></i>${s}</span>`).join('')}</div></section>
 <section class="panel day-list" aria-live="polite"><h3>${formatLongDate(selectedDay)}</h3>
 ${selected.map((b) => `<article><span class="status ${statusClass(b.status)}">${b.status}</span><h4>${escapeHtml(b.name)}</h4><p>${escapeHtml(b.facility)} · ${escapeHtml(b.customer)}</p>${b.remarks ? `<p>${escapeHtml(b.remarks)}</p>` : ''}${b.receipt ? `<p>OR #${escapeHtml(b.receipt)}</p>` : ''}<div>${paymentSummary(b)}<button class="btn btn-secondary" data-details="${b.id}">Edit</button></div></article>`).join('') || `<p>${state.failed.includes('bookings') ? 'Schedule unavailable.' : calendarFacility ? 'No matching bookings.' : 'No bookings for this date.'}</p>`}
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
          day || (Number(step) ? monthDays(selectedDay, Number(step)).prefix + '-01' : parkToday());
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
function render() {
  if (state.view === 'admin' && state.role !== 'admin') state.view = 'dashboard';
  const titles = {
    dashboard: 'Dashboard',
    equipment: 'Equipment',
    bookings: 'Bookings',
    calendar: 'Calendar',
    customers: 'Customers',
    admin: 'Admin panel',
    settings: 'Settings'
  };
  $('#page-title').textContent = titles[state.view] || 'Dashboard';
  $('#main-content').innerHTML =
    state.view === 'dashboard'
      ? dashboard()
      : ['equipment', 'bookings'].includes(state.view)
        ? listView(state.view)
        : state.view === 'customers'
          ? customerView()
          : state.view === 'calendar'
            ? calendarView()
            : state.view === 'admin'
              ? adminPanel()
              : settings();
  if (state.view === 'settings') bindSettings();
  if (state.view === 'calendar') bindCalendar();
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
    .querySelectorAll('.nav-item')
    .forEach((item) => item.classList.toggle('active', item.dataset.view === state.view));
  document.querySelectorAll('[data-view]').forEach(
    (item) =>
      (item.onclick = (event) => {
        event.preventDefault();
        if (item.dataset.jump) {
          selectedDay = item.dataset.jump;
          calendarFacility = '';
        }
        state.view = item.dataset.view;
        render();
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
  if (venue) venue.onchange = apply;
  function apply() {
    let matches = 0;
    document.querySelectorAll('tbody tr').forEach((row) => {
      row.hidden =
        !Array.from(row.cells)
          .filter((cell) => !cell.querySelector('select'))
          .some((cell) =>
            cell.textContent.toLowerCase().includes(search.value.trim().toLowerCase())
          ) ||
        Boolean(venue?.value && row.dataset.facility !== venue.value) ||
        Boolean(filter?.value && row.dataset.status !== filter.value);
      if (!row.hidden) matches++;
    });
    if ($('#no-results')) $('#no-results').hidden = matches > 0;
  }
  if (search) search.oninput = apply;
  if (filter) filter.onchange = apply;
}

function adminPanel() {
  const members = state.employees.length
    ? state.employees
        .map(
          (employee) =>
            `<div class="member-row"><span class="avatar">${escapeHtml(
              employee.name
                .split(' ')
                .map((part) => part[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()
            )}</span><div><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(accountLabel(employee.email))}${employee.userId === state.user?.id ? ' · You' : ''}</small></div><select ${employee.userId === state.user.id ? 'disabled' : ''} data-edit-employee="${employee.id}" aria-label="${escapeHtml(employee.name)} role"><option value="employee" ${employee.role === 'employee' ? 'selected' : ''}>Employee</option><option value="admin" ${employee.role === 'admin' ? 'selected' : ''}>Admin</option></select><button class="btn btn-danger btn-ghost" data-delete-employee="${employee.id}">Delete</button></div>`
        )
        .join('')
    : '<div class="empty">No employee records yet.</div>';
  return `<div class="page-intro"><div><h2>Staff access</h2><p class="muted">Add staff or change their roles.</p></div><button class="btn btn-primary" data-action="add-employee">+ Add employee</button></div><section class="panel"><div class="panel-head"><h2>Team members</h2><span class="muted">${state.employees.length} members</span></div><div class="member-list">${members}</div></section><p class="muted">Removing an employee ends access to shared records. Their sign-in account remains active.</p>`;
}

let revision = 0;
async function loadCloudData(background = false) {
  const ticket = ++revision;
  const user = state.user;
  if (!supabase || !state.user) return;
  const [bookingsResult, equipmentResult, customersResult] = await Promise.all([
    supabase.from('bookings').select('*').order('rental_date', { ascending: true }),
    supabase.from('equipment').select('*').order('name', { ascending: true }),
    supabase.from('customers').select('*').order('full_name', { ascending: true })
  ]);
  const employeesResult =
    state.role === 'admin'
      ? await supabase.from('employees').select('*').order('full_name', { ascending: true })
      : { data: [], error: null };
  if (ticket !== revision || user !== state.user || (background && $('#app-dialog').open))
    return false;
  const snapshot = () =>
    JSON.stringify([
      state.bookings,
      state.equipment,
      state.customers,
      state.employees,
      state.failed
    ]);
  const previous = background ? snapshot() : null;
  state.failed = Object.entries({
    bookings: bookingsResult,
    equipment: equipmentResult,
    customers: customersResult,
    employees: employeesResult
  })
    .filter(([, result]) => result.error)
    .map(([table]) => table);
  if (!background || !bookingsResult.error)
    state.bookings = (bookingsResult.data || []).map(normalizeBooking);
  if (!background || !equipmentResult.error)
    state.equipment = (equipmentResult.data || []).map(normalizeEquipment);
  if (!background || !customersResult.error)
    state.customers = (customersResult.data || []).map(normalizeCustomer);
  state.employees = (employeesResult.data || []).map(normalizeEmployee);
  return !background || previous !== snapshot();
}

function syncNavigation() {
  $('#account-role').textContent = state.role === 'admin' ? 'Administrator' : 'Employee';
  if (state.role === 'admin') $('[data-view="settings"]').before(adminNav);
  else adminNav.remove();
}
let refreshing = false;
async function refreshTeam(manual = false) {
  if (refreshing || !state.authenticated || document.hidden || $('#app-dialog').open) return;
  refreshing = true;
  const button = $('#refresh');
  button.disabled = true;
  try {
    const user = state.user;
    const profile = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (user !== state.user || $('#app-dialog').open) return;
    const role = profile.data?.role === 'admin' ? 'admin' : 'employee';
    const roleChanged = !profile.error && role !== state.role;
    if (roleChanged) {
      state.role = role;
      state.employees = [];
      syncNavigation();
      render();
    }
    const changed = await loadCloudData(true);
    if (!state.authenticated) return;
    if (changed) {
      const lowOnly = $('#low-only')?.checked;
      const focused = document.activeElement.id;
      const filters = ['#item-search', '#table-search', '#facility-filter', '#status-filter'].map(
        (id) => [id, $(id)?.value]
      );
      render();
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
async function showApp() {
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
  render();
}
function showAuth() {
  applyTheme(false);
  closeMenu();
  $('#app-dialog').close();
  $('#main-content').replaceChildren();
  adminNav.remove();
  state.role = 'employee';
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
  $('#toast-region').append(node);
  setTimeout(() => node.remove(), 3200);
}
function paymentSummary(booking) {
  const paid = booking.paidCents;
  const remaining = paid === null ? null : booking.totalCents - paid;
  const label =
    paid === null
      ? 'Payment not recorded'
      : remaining === 0
        ? 'Paid in full'
        : peso(remaining / 100) + ' balance';
  return `<span class="payment-summary"><strong>${peso(booking.total)} total</strong>
 ${paid === null ? '' : `<small>${peso(paid / 100)} paid</small>`}
 <small class="${paid !== null && !remaining ? 'settled' : ''}">${label}</small></span>`;
}
function amountField(name, label, value, required = false) {
  return `<label class="field">${label} (₱)<input type="number" inputmode="decimal" name="${name}" min="0" max="21474836.47" step="0.01" value="${value == null ? '' : (value / 100).toFixed(2)}" ${required ? 'required' : ''} placeholder="0.00"></label>`;
}
function paymentFields(b) {
  return `<fieldset class="payments"><legend>Payment details</legend>
 ${amountField('total', 'Booking total', b?.totalCents, true)}
 <label class="field">OR number (optional)<input name="receipt" type="text" maxlength="64" value="${escapeHtml(b?.receipt)}" placeholder="Official receipt number"></label>
 ${amountField('reservation', 'Reservation payment', b?.reservationCents || null)}
 ${amountField('paid', 'Total paid', b?.paidCents)}
 <small>Total paid includes the reservation. ${b?.paidCents === null ? 'Enter 0 for an unpaid booking.' : 'Leave blank if only the reservation was paid.'}</small>
 <div class="payment-preview"><output aria-live="polite"></output><button type="button" class="btn btn-secondary" data-paid>Paid in full</button></div></fieldset>`;
}
function openBooking(booking) {
  const editing = Boolean(booking);
  const unknown = editing && booking.paidCents === null;
  const current = booking?.facility;
  const legacy = editing && !facilities.includes(current);
  const customerOptions = state.customers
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
 <label class="field">Customer phone<input name="customerPhone" type="tel"></label></fieldset>`;
  dialog(
    editing ? 'Edit booking' : 'New booking',
    `<label class="field">Event name<input name="name" value="${escapeHtml(booking?.name)}" required placeholder="e.g. Community gathering"></label>
 ${legacy ? `<label class="field">Facility<select name="facility"><option value="">Keep current · ${escapeHtml(current || 'Unspecified')}</option>${facilityOptions()}</select></label>` : facilityField(current)}
 ${customerField}
 <label class="field">Event date<input name="date" type="date" required value="${booking?.rawDate || ''}"></label>
 ${detailFields(booking)}${paymentFields(booking)}`,
    editing ? 'Save changes' : 'Create booking',
    async (v) => {
      const amounts = paymentAmounts(v, unknown);
      const receipt = v.receipt.trim() || null;
      if (v.facility && !facilities.includes(v.facility)) throw Error('Select a facility.');
      if (editing) {
        const changes = {
          event_name: v.name,
          rental_date: v.date,
          status: v.status,
          remarks: v.remarks.trim(),
          or_number: receipt,
          ...amounts
        };
        if (v.facility) changes.facility = v.facility;
        if (v.customerId && v.customerId !== booking.customerId) {
          const contact = state.customers.find((c) => c.id === v.customerId);
          if (!contact) throw Error('Refresh and choose a customer again.');
          changes.customer_id = contact.id;
          changes.customer_name = contact.name;
        }
        const { data, error } = await supabase
          .from('bookings')
          .update(changes)
          .eq('id', booking.id)
          .eq('revision', booking.revision)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data)
          throw Error(
            'This booking changed or was removed. Close this form and refresh before editing again.'
          );
        if (state.view === 'calendar' || booking.rawDate !== v.date) {
          selectedDay = v.date;
          if (calendarFacility && calendarFacility !== v.facility) calendarFacility = '';
        }
        return booking.rawDate === v.date
          ? 'Booking updated'
          : 'Rescheduled for ' + formatDate(v.date);
      }
      const { error } = await supabase.rpc('book_with_payment', {
        p_status: v.status,
        p_remarks: v.remarks.trim(),
        p_customer_id: v.customerId || null,
        p_name: v.customer || '',
        p_email: v.customerEmail || '',
        p_phone: v.customerPhone || '',
        p_event: v.name,
        p_facility: v.facility,
        p_date: v.date,
        p_cents: amounts.total_cents,
        p_or_number: receipt,
        p_reservation: amounts.reservation_cents,
        p_paid: amounts.paid_cents
      });
      if (error) throw error;
      return 'Booking saved';
    }
  );
  const form = $('#app-dialog form');
  const { customerId, total, paid, reservation } = form.elements;
  if (!editing)
    customerId.onchange = () => {
      const fields = $('.new-contact');
      fields.disabled = fields.hidden = Boolean(customerId.value);
    };
  const preview = () => {
    const output = form.querySelector('output');
    const full = form.querySelector('[data-paid]');
    full.disabled = !total.value || !total.validity.valid;
    paid.placeholder = reservation.value || '0.00';
    output.classList.remove('invalid');
    if (!total.value) {
      output.textContent = 'Enter a booking total';
      return;
    }
    try {
      const amounts = paymentAmounts(
        { total: total.value, reservation: reservation.value, paid: paid.value },
        unknown
      );
      output.textContent =
        amounts.paid_cents === null
          ? 'Payment not recorded'
          : `Paid ${peso(amounts.paid_cents / 100)} · Balance ${peso((amounts.total_cents - amounts.paid_cents) / 100)}`;
    } catch (error) {
      output.classList.add('invalid');
      output.textContent = error.message;
    }
  };
  // Follow changes to the deposit until staff enter a separate cumulative payment.
  let followsDeposit = booking?.paidCents == null || booking.paidCents === booking.reservationCents;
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
  modal.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2></div><form class="dialog-form">${fields}<div role="alert" hidden></div><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button><button type="submit" class="btn btn-primary">${button}</button></div></form>`;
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
      for (const field of form.querySelectorAll('input:not([type=password]):enabled')) {
        values[field.name] = field.value.trim();
        if (field.required && !values[field.name])
          throw Error('Please fill in all required fields.');
      }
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
  modal.showModal();
}
function openEquipment(item, preset = '') {
  dialog(
    item ? 'Edit equipment' : 'Add equipment',
    `
 <label class="field">Equipment name<input name="name" required value="${escapeHtml(item?.name ?? preset)}"></label>
 <label class="field">Stock quantity<input name="stock" type="number" min="0" required value="${item?.stock ?? ''}"></label>`,
    'Save equipment',
    async (v) => {
      const values = {
        name: v.name,
        stock: Number(v.stock)
      };
      const table = supabase.from('equipment');
      const query = item
        ? table.update(values).eq('id', item.id).eq('stock', item.stock).eq('name', item.name)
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
 <label class="field">Password<input name="password" type="password" autocomplete="new-password" required minlength="10" placeholder="At least 10 characters"></label>
 <label class="field">Confirm password<input name="repeat" type="password" autocomplete="new-password" required minlength="10"></label>
 <p class="muted">Share the password privately. The employee can change it in Settings.</p>`,
    'Create account',
    async (v) => {
      if (v.password !== v.repeat) throw Error('Passwords do not match.');
      const { data, error } = await supabase.functions.invoke('invite-employee', {
        body: { name: v.name, username: v.username.toLowerCase(), password: v.password }
      });
      if (error) {
        const detail = await error.context?.json?.().catch(() => null);
        throw Error(detail?.error || detail?.message || error.message);
      }
      if (!data?.username) throw Error('Account creation could not be verified.');
      return 'Employee account created for ' + data.username;
    }
  );
}
function settings() {
  return `<section class="panel preferences"><div class="panel-head"><h2>My account</h2></div>
 <div class="setting"><div><strong>Display name</strong><small>${escapeHtml(state.user.user_metadata?.full_name || 'Set your name')}</small></div><button class="btn btn-secondary" id="rename">Edit name</button></div>
 <div class="setting"><div><strong>${escapeHtml(accountLabel(state.user.email))}</strong><small>${state.role === 'admin' ? 'Administrator' : 'Employee'}</small></div></div>
 <div class="setting"><div><strong>Password</strong><small>Keep your sign-in details private.</small></div><button class="btn btn-primary" id="password">Set password</button></div>
 <label class="setting switch"><div><strong>Dark mode</strong><small>Use a dark background on this account.</small></div><input id="dark-mode" type="checkbox" role="switch" aria-label="Dark mode" ${state.user.user_metadata?.dark_mode === true ? 'checked' : ''}><span aria-hidden="true"></span></label></section>`;
}
function applyTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
}
async function updateAccount(changes) {
  const { data, error } = await supabase.auth.updateUser(changes);
  if (error) throw error;
  state.user = data.user;
  return 'Account updated';
}
function bindSettings() {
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
      '<label class="field">New password<input name="password" type="password" required autocomplete="new-password" minlength="10" placeholder="At least 10 characters"></label><label class="field">Confirm password<input name="repeat" type="password" autocomplete="new-password" required></label>',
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
function openCustomer() {
  dialog(
    'New customer',
    `<label class="field">Full name<input name="name" required></label><label class="field">Email<input name="email" type="email"></label><label class="field">Phone<input name="phone" type="tel"></label>`,
    'Save customer',
    async (v) => {
      const { data, error } = await supabase.rpc('save_customer', {
        p_name: v.name,
        p_email: v.email,
        p_phone: v.phone
      });
      if (error) throw error;
      return state.customers.some((c) => c.id === data)
        ? 'Customer already in directory'
        : 'Customer saved';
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
  control.disabled = true;
  try {
    const { error } = editor
      ? await supabase.rpc('set_employee_role', {
          p_employee_id: editor.dataset.editEmployee,
          p_role: editor.value
        })
      : await supabase
          .from('bookings')
          .update({ status: status.value })
          .eq('id', status.dataset.bookingStatus)
          .eq('status', original)
          .select('id')
          .single();
    if (error) throw error;
    const filters = ['#table-search', '#facility-filter', '#status-filter'].map((id) => [
      id,
      $(id)?.value
    ]);
    await loadCloudData();
    render();
    if (status && state.view === 'bookings') {
      for (const [id, value] of filters) if (value !== undefined) $(id).value = value;
      $('#table-search').oninput();
    }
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
    await loadCloudData();
    render();
    return;
  }
  const edit = event.target.closest('[data-edit-item]');
  if (edit) openEquipment(state.equipment.find((i) => i.id === edit.dataset.editItem));
  const deleteBooking = event.target.closest('[data-delete-booking]');
  const deleteEquipment = event.target.closest('[data-delete-equipment]');
  const deleteEmployee = event.target.closest('[data-delete-employee]');
  const deleteCustomer = event.target.closest('[data-delete-customer]');
  if (deleteCustomer) {
    if (!window.confirm('Delete this customer record? Existing bookings will remain.')) return;
    const { error } = await supabase.rpc('delete_customer', {
      p_customer_id: deleteCustomer.dataset.deleteCustomer
    });
    if (error) {
      showToast(error.message);
      return;
    }
    await loadCloudData();
    render();
    showToast('Customer deleted');
    return;
  }
  if (deleteEmployee) {
    if (state.role !== 'admin') return;
    const employee = state.employees.find(
      (item) => item.id === deleteEmployee.dataset.deleteEmployee
    );
    if (employee?.userId === state.user?.id) {
      showToast('You cannot delete your own Admin account here');
      return;
    }
    if (
      !window.confirm(
        'Remove this employee from the park workspace? Their login will remain active.'
      )
    )
      return;
    const { error } = await supabase.rpc('delete_employee', {
      p_employee_id: deleteEmployee.dataset.deleteEmployee
    });
    if (error) {
      showToast(error.message);
      return;
    }
    await loadCloudData();
    render();
    showToast('Employee deleted');
    return;
  }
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
    await loadCloudData();
    render();
    showToast(`${table[0].toUpperCase()}${table.slice(1)} deleted`);
  }
});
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
  const submit = $('.auth-submit');
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  submit.disabled = false;
  submit.textContent = 'Sign in';
  if (error) {
    showToast(error.message);
    return;
  }
  linkLogin = false;
  $('#login-password').value = '';
  await applyProfileRole(data.user);
  await showApp();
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
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin
  });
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
const adminNav = $('.admin-only');
adminNav.remove();
adminNav.hidden = false;
bootstrapAuth();
