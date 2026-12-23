import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

const state = {
  authenticated: false,
  role: 'admin',
  user: null,
  view: 'dashboard',
  bookings: [],
  equipment: [],
  employees: [],
  customers: [],
};

const peso = (value) => `₱${value.toLocaleString('en-PH')}`;
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
const formatDate = (value) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) : 'No date';
const formatLongDate = (value) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }) : 'No date';
const normalizeBooking = (booking) => ({ id: booking.id, name: booking.event_name, customer: booking.customer_name, rawDate: booking.rental_date, date: formatDate(booking.rental_date), status: booking.status[0].toUpperCase() + booking.status.slice(1), total: Math.round((booking.total_cents || 0) / 100), createdAt: booking.created_at });
const normalizeEquipment = (item) => ({ id: item.id, name: item.name, category: item.category, stock: item.stock, rate: Math.round((item.daily_rate_cents || 0) / 100) });
const normalizeEmployee = (employee) => ({ id: employee.id, userId: employee.user_id, name: employee.full_name, email: employee.email, role: employee.role });
const normalizeCustomer = (customer) => ({ id: customer.id, name: customer.full_name, email: customer.email || '', phone: customer.phone || '' });

function statusClass(status) { return status.toLowerCase(); }
function bookingRows() {
  return state.bookings.map((booking) => `<div class="booking-row">
    <div><p class="booking-name">${escapeHtml(booking.name)}</p><p class="booking-sub">${escapeHtml(booking.customer)}</p></div>
    <div class="booking-sub">${escapeHtml(booking.date)}</div>
    <span class="status ${statusClass(booking.status)}">${booking.status}</span>
    <div class="amount">${peso(booking.total)}<small>total</small></div>
  </div>`).join('');
}

function dashboard() {
  const activeBookings = state.bookings.filter((booking) => !['Completed', 'Cancelled'].includes(booking.status));
  const revenue = state.bookings.reduce((total, booking) => total + booking.total, 0);
  const utilization = state.equipment.length ? Math.round(state.equipment.filter((item) => item.stock > 0).length / state.equipment.length * 100) : 0;
  const firstName = state.user?.user_metadata?.full_name?.split(' ')[0] || state.user?.email?.split('@')[0] || 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const upcoming = [...state.bookings].filter((booking) => !['Completed', 'Cancelled'].includes(booking.status)).sort((a, b) => a.rawDate.localeCompare(b.rawDate)).slice(0, 5);
  return `<div class="dashboard-hero"><div><p class="eyebrow">Supabase workspace</p><h2>${greeting}, ${escapeHtml(firstName)}.</h2><p>Keep every booking, customer, and piece of equipment in sync.</p><div class="hero-meta"><span class="online-dot"></span><span>Cloud workspace connected</span><span class="hero-divider"></span><span>${new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'short', day: 'numeric' })}</span></div></div><button class="btn btn-light" data-action="new-booking">+ New booking</button></div>
  <section class="stats-grid" aria-label="Business overview">
    <article class="stat-card"><div class="stat-top"><span>Total bookings</span><span class="stat-icon">▣</span></div><p class="stat-value">${state.bookings.length}</p><p class="stat-note">${activeBookings.length} active</p></article>
    <article class="stat-card"><div class="stat-top"><span>Booking revenue</span><span class="stat-icon">₱</span></div><p class="stat-value">${peso(revenue)}</p><p class="stat-note">From cloud records</p></article>
    <article class="stat-card"><div class="stat-top"><span>Equipment items</span><span class="stat-icon">▦</span></div><p class="stat-value">${state.equipment.length}</p><p class="stat-note">Stored in Supabase</p></article>
    <article class="stat-card"><div class="stat-top"><span>Stock availability</span><span class="stat-icon">◌</span></div><p class="stat-value">${utilization}%</p><p class="stat-note">${state.equipment.length ? 'Based on active inventory' : 'Add equipment to track stock'}</p></article>
  </section>
  <div class="quick-actions" aria-label="Quick actions"><button class="quick-action" data-action="new-booking"><span class="quick-icon green">＋</span><span><strong>Create a booking</strong><small>Reserve equipment for a customer</small></span><span class="quick-arrow">→</span></button><button class="quick-action" data-action="new-customer"><span class="quick-icon blue">♙</span><span><strong>Add a customer</strong><small>Build your customer directory</small></span><span class="quick-arrow">→</span></button><button class="quick-action" data-action="new-equipment"><span class="quick-icon gold">▦</span><span><strong>Add equipment</strong><small>Keep your inventory current</small></span><span class="quick-arrow">→</span></button></div>
  <div class="dashboard-grid"><section class="panel"><div class="panel-head"><div><h2>Upcoming bookings</h2><small class="panel-kicker">Your next rentals</small></div><a href="#" data-view="bookings">View all →</a></div><div class="booking-list">${upcoming.length ? upcoming.map((booking) => `<div class="booking-row"><div><p class="booking-name">${escapeHtml(booking.name)}</p><p class="booking-sub">${escapeHtml(booking.customer)}</p></div><div class="booking-sub">${escapeHtml(booking.date)}</div><span class="status ${statusClass(booking.status)}">${booking.status}</span><div class="amount">${peso(booking.total)}<small>total</small></div></div>`).join('') : '<div class="empty"><span class="empty-icon">✓</span><strong>Your schedule is clear</strong><span>Create a booking to see it here.</span></div>'}</div></section>
  <aside class="panel"><div class="panel-head"><div><h2>Workspace health</h2><small class="panel-kicker">Live connection status</small></div><span class="health-badge"><span class="online-dot"></span>Healthy</span></div><div class="activity"><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Supabase connected</strong></p><small>Bookings, customers, and equipment sync to the cloud.</small></div></div><div class="activity-item"><span class="activity-dot"></span><div><p><strong>${state.customers.length} customers in directory</strong></p><small>Customer information stays attached to your rentals.</small></div></div></div></aside></div>`;
}

function listView(type) {
  const isEquipment = type === 'equipment';
  const title = isEquipment ? 'Equipment' : type[0].toUpperCase() + type.slice(1);
  const rows = isEquipment ? state.equipment.map((item) => `<tr><td><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.category)}</small></td><td>${item.stock} units</td><td>${peso(item.rate)} / day</td><td><span class="status confirmed">Available</span></td><td><button class="btn btn-danger btn-ghost" data-delete-equipment="${item.id}">Delete</button></td></tr>`).join('') : state.bookings.map((b) => `<tr><td><strong>${escapeHtml(b.name)}</strong><small>${escapeHtml(b.customer)}</small></td><td>${escapeHtml(b.date)}</td><td>${peso(b.total)}</td><td><span class="status ${statusClass(b.status)}">${b.status}</span></td><td><button class="btn btn-danger btn-ghost" data-delete-booking="${b.id}">Delete</button></td></tr>`).join('');
  const empty = `<tr><td colspan="5"><div class="empty">No ${title.toLowerCase()} records yet.</div></td></tr>`;
  return `<div class="page-intro"><div><p class="eyebrow">Supabase workspace</p><h2>${title}</h2><p class="muted">${isEquipment ? 'Inventory stored in your cloud workspace.' : 'Bookings stored in your cloud workspace.'}</p></div><button class="btn btn-primary" data-action="${isEquipment ? 'new-equipment' : 'new-booking'}">+ New ${isEquipment ? 'equipment' : 'booking'}</button></div><div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search ${title.toLowerCase()}…" aria-label="Search ${title.toLowerCase()}">${!isEquipment ? '<select class="btn btn-secondary" id="status-filter" aria-label="Filter booking status"><option value="all">All statuses</option><option value="confirmed">Confirmed</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>' : ''}</div><section class="panel table-wrap"><table><thead><tr><th>${isEquipment ? 'Item' : 'Booking'}</th><th>${isEquipment ? 'Stock' : 'Rental dates'}</th><th>${isEquipment ? 'Daily rate' : 'Total'}</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows || empty}</tbody></table></section>`;
}

function customerView() {
  const rows = state.customers.map((customer) => `<tr><td><strong>${escapeHtml(customer.name)}</strong><small>${escapeHtml(customer.email || 'No email')}</small></td><td>${escapeHtml(customer.phone || '—')}</td><td>${state.bookings.filter((booking) => booking.customer === customer.name).length} bookings</td><td><button class="btn btn-danger btn-ghost" data-delete-customer="${customer.id}">Delete</button></td></tr>`).join('');
  return `<div class="page-intro"><div><p class="eyebrow">Supabase workspace</p><h2>Customers</h2><p class="muted">Customer records connected to your rentals.</p></div><button class="btn btn-primary" data-action="new-customer">+ New customer</button></div><div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search customers…" aria-label="Search customers"></div><section class="panel table-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Bookings</th><th>Actions</th></tr></thead><tbody>${rows || '<tr><td colspan="4"><div class="empty">No customers yet. Add one or create a booking.</div></td></tr>'}</tbody></table></section>`;
}

function calendarView() {
  const events = [...state.bookings].sort((a, b) => a.rawDate.localeCompare(b.rawDate));
  const monthLabel = new Date().toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
  return `<div class="page-intro"><div><p class="eyebrow">Supabase workspace</p><h2>Calendar</h2><p class="muted">Your rental schedule from cloud bookings.</p></div><button class="btn btn-primary" data-action="new-booking">+ New booking</button></div><section class="panel calendar-panel"><div class="calendar-toolbar"><div><p class="eyebrow">Schedule</p><h3>${monthLabel}</h3></div><span class="calendar-count">${events.length} ${events.length === 1 ? 'booking' : 'bookings'}</span></div>${events.length ? `<div class="agenda-list">${events.map((event) => `<article class="agenda-item"><div class="agenda-date"><strong>${escapeHtml(event.date)}</strong><small>${escapeHtml(formatLongDate(event.rawDate))}</small></div><div><strong>${escapeHtml(event.name)}</strong><small>${escapeHtml(event.customer)} · ${peso(event.total)}</small></div><span class="status ${statusClass(event.status)}">${event.status}</span></article>`).join('')}</div>` : '<div class="empty"><span class="empty-icon">□</span><strong>Your calendar is clear</strong><span>New bookings will appear here automatically.</span></div>'}</section>`;
}

function render() {
  const titles = { dashboard: 'Dashboard', equipment: 'Equipment', bookings: 'Bookings', calendar: 'Calendar', customers: 'Customers', admin: 'Admin panel', settings: 'Settings' };
  $('#page-title').textContent = titles[state.view] || 'Dashboard';
  $('#main-content').innerHTML = state.view === 'dashboard' ? dashboard() : ['equipment', 'bookings'].includes(state.view) ? listView(state.view) : state.view === 'customers' ? customerView() : state.view === 'calendar' ? calendarView() : state.view === 'admin' ? adminPanel() : `<div class="page-intro"><div><p class="eyebrow">RentReady</p><h2>${titles[state.view]}</h2><p class="muted">This view is ready for your workspace data.</p></div></div><section class="panel empty">No records to show yet.</section>`;
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.view === state.view));
  document.querySelectorAll('[data-view]').forEach((item) => item.onclick = (event) => { event.preventDefault(); state.view = item.dataset.view; render(); closeMenu(); });
  const search = $('#table-search');
  if (search) search.oninput = () => document.querySelectorAll('tbody tr').forEach((row) => { row.hidden = !row.textContent.toLowerCase().includes(search.value.toLowerCase()); });
  const statusFilter = $('#status-filter');
  if (statusFilter) statusFilter.onchange = () => document.querySelectorAll('tbody tr').forEach((row) => { row.hidden = statusFilter.value !== 'all' && !row.textContent.toLowerCase().includes(statusFilter.value); });
}

function adminPanel() {
  const members = state.employees.length ? state.employees.map((employee) => `<div class="member-row"><span class="avatar">${escapeHtml(employee.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase())}</span><div><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(employee.email)}${employee.userId === state.user?.id ? ' · You' : ''}</small></div><select data-edit-employee="${employee.id}" aria-label="${escapeHtml(employee.name)} role"><option value="employee" ${employee.role === 'employee' ? 'selected' : ''}>Employee</option><option value="admin" ${employee.role === 'admin' ? 'selected' : ''}>Admin</option></select><button class="btn btn-danger btn-ghost" data-delete-employee="${employee.id}">Delete</button></div>`).join('') : '<div class="empty">No employee records yet.</div>';
  return `<div class="page-intro"><div><p class="eyebrow">Workspace administration</p><h2>Admin panel</h2><p class="muted">Manage access and keep your rental team aligned.</p></div><button class="btn btn-primary" data-action="invite-staff">+ Invite staff</button></div><div class="admin-grid"><section class="panel"><div class="panel-head"><h2>Team members</h2><span class="muted">${state.employees.length} members</span></div><div class="member-list">${members}</div></section><section class="panel"><div class="panel-head"><h2>Workspace settings</h2></div><div class="settings-list"><div><strong>Business profile</strong><small>RentReady Events PH</small><button class="btn btn-ghost">Edit</button></div><div><strong>Booking approvals</strong><small>Require admin approval before confirmation</small><label class="switch"><input type="checkbox" checked><span></span></label></div><div><strong>Employee permissions</strong><small>Manage equipment and draft bookings</small><button class="btn btn-ghost">Configure</button></div></div></section></div><section class="panel admin-activity"><div class="panel-head"><h2>Admin activity</h2><a href="#">View audit log →</a></div><div class="activity"><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Cloud employee records</strong></p><small>Role changes and deletions are protected by Supabase policies.</small></div></div></div></section>`;
}

async function loadCloudData() {
  if (!supabase || !state.user) return;
  const [bookingsResult, equipmentResult, customersResult] = await Promise.all([
    supabase.from('bookings').select('*').order('rental_date', { ascending: true }),
    supabase.from('equipment').select('*').order('name', { ascending: true }),
    supabase.from('customers').select('*').order('full_name', { ascending: true }),
  ]);
  const employeesResult = state.role === 'admin' ? await supabase.from('employees').select('*').order('full_name', { ascending: true }) : { data: [], error: null };
  if (bookingsResult.error && !bookingsResult.error.message.includes('relation')) showToast(bookingsResult.error.message);
  if (equipmentResult.error && !equipmentResult.error.message.includes('relation')) showToast(equipmentResult.error.message);
  state.bookings = (bookingsResult.data || []).map(normalizeBooking);
  state.equipment = (equipmentResult.data || []).map(normalizeEquipment);
  state.customers = (customersResult.data || []).map(normalizeCustomer);
  state.employees = (employeesResult.data || []).map(normalizeEmployee);
}

async function showApp() { $('#auth-screen').hidden = true; $('#sidebar').hidden = false; $('.app-shell').hidden = false; $('.admin-only').hidden = state.role !== 'admin'; $('#sign-out').hidden = false; $('#workspace-user').textContent = state.user?.email || 'Supabase workspace'; await loadCloudData(); render(); }
function showAuth() { state.authenticated = false; $('#auth-screen').hidden = false; $('#sidebar').hidden = true; $('.app-shell').hidden = true; }
async function applyProfileRole(user) {
  state.user = user;
  if (!supabase || !user) return;
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  state.role = data?.role || (user.app_metadata?.role === 'admin' || user.user_metadata?.role === 'admin' ? 'admin' : 'employee');
}

function showToast(message) { const node = document.createElement('div'); node.className = 'toast'; node.textContent = message; $('#toast-region').append(node); setTimeout(() => node.remove(), 3200); }
function openBooking() {
  $('#app-dialog').innerHTML = `<div class="dialog-head"><p class="eyebrow">Create a rental</p><h2 id="dialog-title">New booking</h2></div><form class="dialog-form" id="booking-form"><label class="field">Event name<input name="name" required placeholder="e.g. Santos Wedding Reception"></label><label class="field">Customer name<input name="customer" required placeholder="Customer or business name"></label><label class="field">Customer email<input name="customerEmail" type="email" placeholder="customer@example.com"></label><label class="field">Customer phone<input name="customerPhone" type="tel" placeholder="09xx xxx xxxx"></label><label class="field">Event date<input name="date" type="date" required></label><label class="field">Estimated total<input name="total" type="number" min="0" required placeholder="0"></label><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button><button class="btn btn-primary">Create booking</button></div></form>`;
  $('#app-dialog').showModal();
  $('#booking-form').onsubmit = async (event) => { event.preventDefault(); const data = new FormData(event.currentTarget); if (!supabase || !state.user) { showToast('Supabase is not connected'); return; } const customerName = String(data.get('customer')); const { error: customerError } = await supabase.from('customers').insert({ owner_id: state.user.id, full_name: customerName, email: String(data.get('customerEmail') || ''), phone: String(data.get('customerPhone') || '') }); if (customerError && !customerError.message.includes('duplicate')) { showToast(customerError.message); return; } const { error } = await supabase.from('bookings').insert({ owner_id: state.user.id, event_name: String(data.get('name')), customer_name: customerName, rental_date: String(data.get('date')), status: 'pending', total_cents: Math.round((Number(data.get('total')) || 0) * 100) }); if (error) { showToast(error.message); return; } $('#app-dialog').close(); await loadCloudData(); state.view = 'dashboard'; render(); showToast('Booking and customer saved to Supabase'); };
}
function openEquipment() {
  $('#app-dialog').innerHTML = `<div class="dialog-head"><p class="eyebrow">Inventory</p><h2 id="dialog-title">New equipment</h2></div><form class="dialog-form" id="equipment-form"><label class="field">Equipment name<input name="name" required placeholder="e.g. Round banquet table"></label><label class="field">Category<input name="category" required placeholder="e.g. Furniture"></label><label class="field">Stock quantity<input name="stock" type="number" min="0" required placeholder="0"></label><label class="field">Daily rate<input name="rate" type="number" min="0" required placeholder="0"></label><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button><button class="btn btn-primary">Save equipment</button></div></form>`;
  $('#app-dialog').showModal();
  $('#equipment-form').onsubmit = async (event) => { event.preventDefault(); const data = new FormData(event.currentTarget); if (!supabase || !state.user) { showToast('Supabase is not connected'); return; } const { error } = await supabase.from('equipment').insert({ owner_id: state.user.id, name: String(data.get('name')), category: String(data.get('category')), stock: Number(data.get('stock')) || 0, daily_rate_cents: Math.round((Number(data.get('rate')) || 0) * 100) }); if (error) { showToast(error.message); return; } $('#app-dialog').close(); await loadCloudData(); state.view = 'equipment'; render(); showToast('Equipment saved to Supabase'); };
}
function openCustomer() {
  $('#app-dialog').innerHTML = `<div class="dialog-head"><p class="eyebrow">Customer directory</p><h2 id="dialog-title">New customer</h2></div><form class="dialog-form" id="customer-form"><label class="field">Full name<input name="name" required placeholder="Customer or business name"></label><label class="field">Email<input name="email" type="email" placeholder="customer@example.com"></label><label class="field">Phone<input name="phone" type="tel" placeholder="09xx xxx xxxx"></label><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button><button class="btn btn-primary">Save customer</button></div></form>`;
  $('#app-dialog').showModal();
  $('#customer-form').onsubmit = async (event) => { event.preventDefault(); const data = new FormData(event.currentTarget); if (!supabase || !state.user) { showToast('Supabase is not connected'); return; } const { error } = await supabase.from('customers').insert({ owner_id: state.user.id, full_name: String(data.get('name')), email: String(data.get('email') || ''), phone: String(data.get('phone') || '') }); if (error) { showToast(error.message); return; } $('#app-dialog').close(); await loadCloudData(); state.view = 'customers'; render(); showToast('Customer saved to Supabase'); };
}
function closeMenu() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); $('#menu-toggle').setAttribute('aria-expanded', 'false'); }

$('#today-label').textContent = new Date().toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
$('#menu-toggle').onclick = () => { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('open'); $('#menu-toggle').setAttribute('aria-expanded', $('#sidebar').classList.contains('open')); };
$('#scrim').onclick = closeMenu;
document.addEventListener('change', async (event) => { const editor = event.target.closest('[data-edit-employee]'); if (!editor || !supabase || state.role !== 'admin') return; const { error } = await supabase.from('employees').update({ role: editor.value }).eq('id', editor.dataset.editEmployee); if (error) { showToast(error.message); return; } await loadCloudData(); render(); showToast('Employee role updated'); });
document.addEventListener('click', async (event) => { if (event.target.closest('[data-action="new-booking"]')) openBooking(); if (event.target.closest('[data-action="new-equipment"]')) openEquipment(); if (event.target.closest('[data-action="new-customer"]')) openCustomer(); if (event.target.closest('[data-close-dialog]')) $('#app-dialog').close(); if (event.target.closest('[data-action="invite-staff"]')) showToast('Invitation flow is ready to connect to your auth provider'); const deleteBooking = event.target.closest('[data-delete-booking]'); const deleteEquipment = event.target.closest('[data-delete-equipment]'); const deleteEmployee = event.target.closest('[data-delete-employee]'); const deleteCustomer = event.target.closest('[data-delete-customer]'); if (deleteCustomer) { if (!window.confirm('Delete this customer record? Existing bookings will remain.')) return; const { error } = await supabase.rpc('delete_customer', { p_customer_id: deleteCustomer.dataset.deleteCustomer }); if (error) { showToast(error.message); return; } await loadCloudData(); render(); showToast('Customer deleted'); return; } if (deleteEmployee) { const employee = state.employees.find((item) => item.id === deleteEmployee.dataset.deleteEmployee); if (employee?.userId === state.user?.id) { showToast('You cannot delete your own Admin account here'); return; } if (!window.confirm('Delete this employee record? This does not delete their Auth account.')) return; const { error } = await supabase.rpc('delete_employee', { p_employee_id: deleteEmployee.dataset.deleteEmployee }); if (error) { showToast(error.message); return; } await loadCloudData(); render(); showToast('Employee deleted'); return; } if (deleteBooking || deleteEquipment) { const table = deleteBooking ? 'booking' : 'equipment'; if (!window.confirm(`Delete this ${table}? This cannot be undone.`)) return; const functionName = deleteBooking ? 'delete_booking' : 'delete_equipment'; const parameter = deleteBooking ? { p_booking_id: deleteBooking.dataset.deleteBooking } : { p_equipment_id: deleteEquipment.dataset.deleteEquipment }; const { error } = await supabase.rpc(functionName, parameter); if (error) { showToast(error.message); return; } await loadCloudData(); render(); showToast(`${table[0].toUpperCase()}${table.slice(1)} deleted`); } });
document.querySelectorAll('.role-option').forEach((button) => button.onclick = () => { state.role = button.dataset.role; document.querySelectorAll('.role-option').forEach((option) => { const active = option === button; option.classList.toggle('active', active); option.setAttribute('aria-selected', active); }); $('.auth-submit').textContent = `Sign in as ${state.role[0].toUpperCase()}${state.role.slice(1)}`; });
$('#login-form').onsubmit = async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const email = String(form.get('email') || '').trim();
  const password = String(form.get('password') || '');
  if (!supabase) { showToast('Add Supabase environment variables to enable sign in'); return; }
  const submit = $('.auth-submit');
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  submit.disabled = false;
  submit.textContent = `Sign in as ${state.role[0].toUpperCase()}${state.role.slice(1)}`;
  if (error) { showToast(error.message); return; }
  await applyProfileRole(data.user);
  state.authenticated = true;
  await showApp();
  showToast(`${state.role[0].toUpperCase()}${state.role.slice(1)} workspace loaded`);
};
$('#forgot-password').onclick = async (event) => {
  event.preventDefault();
  if (!supabase) { showToast('Add Supabase environment variables to enable password reset'); return; }
  const email = $('#login-email').value.trim();
  if (!email) { showToast('Enter your work email first'); return; }
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  showToast(error ? error.message : 'Password reset email sent');
};
$('#sign-out').onclick = async () => { if (supabase) await supabase.auth.signOut(); showAuth(); };

async function bootstrapAuth() {
  if (!supabase) { showAuth(); return; }
  const { data } = await supabase.auth.getSession();
  if (!data.session) { showAuth(); return; }
  await applyProfileRole(data.session.user);
  state.authenticated = true;
  await showApp();
  supabase.auth.onAuthStateChange((_event, session) => { if (!session) showAuth(); });
}

bootstrapAuth();
