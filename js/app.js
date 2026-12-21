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
  equipment: [
    ['Round banquet table', 'Furniture', 18, 650], ['Chiavari chair', 'Seating', 120, 180], ['Warm string lights', 'Lighting', 14, 900], ['Portable sound system', 'Audio', 6, 2500], ['White canopy tent', 'Structures', 4, 4800],
  ],
};

const peso = (value) => `₱${value.toLocaleString('en-PH')}`;
const $ = (selector) => document.querySelector(selector);

function statusClass(status) { return status.toLowerCase(); }
function bookingRows() {
  return state.bookings.map((booking) => `<div class="booking-row">
    <div><p class="booking-name">${booking.name}</p><p class="booking-sub">${booking.customer}</p></div>
    <div class="booking-sub">${booking.date}</div>
    <span class="status ${statusClass(booking.status)}">${booking.status}</span>
    <div class="amount">${peso(booking.total)}<small>total</small></div>
  </div>`).join('');
}

function dashboard() {
  return `<div class="page-intro"><div><p class="eyebrow">Monday, December 21, 2026</p><h2>Good morning, Vince.</h2><p class="muted">Here’s what’s happening with your rentals today.</p></div><button class="btn btn-primary" data-action="new-booking">+ New booking</button></div>
  <section class="stats-grid" aria-label="Business overview">
    <article class="stat-card"><div class="stat-top"><span>Revenue this month</span><span class="stat-icon">↗</span></div><p class="stat-value">₱86,400</p><p class="stat-note"><span class="positive">+12.8%</span> vs last month</p></article>
    <article class="stat-card"><div class="stat-top"><span>Active bookings</span><span class="stat-icon">▣</span></div><p class="stat-value">0</p><p class="stat-note">No upcoming events</p></article>
    <article class="stat-card"><div class="stat-top"><span>Equipment utilization</span><span class="stat-icon">◌</span></div><p class="stat-value">78%</p><p class="stat-note"><span class="positive">+4.2%</span> this month</p></article>
    <article class="stat-card"><div class="stat-top"><span>Outstanding balance</span><span class="stat-icon">₱</span></div><p class="stat-value">₱0</p><p class="stat-note">No outstanding balance</p></article>
  </section>
  <div class="dashboard-grid"><section class="panel"><div class="panel-head"><h2>Upcoming bookings</h2><a href="#" data-view="bookings">View all →</a></div><div class="booking-list">${state.bookings.length ? bookingRows() : '<div class="empty">No bookings yet. Create your first rental to get started.</div>'}</div></section>
  <aside class="panel"><div class="panel-head"><h2>Recent activity</h2><a href="#">This week</a></div><div class="activity"><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Payment received</strong> from Mia Santos</p><small>₱9,250 · 12 minutes ago</small></div></div><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Booking confirmed</strong> for Northstar PH</p><small>Today at 9:42 AM</small></div></div><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Equipment returned</strong> by Paolo Ramos</p><small>Yesterday at 4:18 PM</small></div></div><div class="activity-item"><span class="activity-dot"></span><div><p><strong>New customer added</strong> Lara Alcantara</p><small>Yesterday at 2:05 PM</small></div></div></div></aside></div>`;
}

function listView(type) {
  const isEquipment = type === 'equipment';
  const title = isEquipment ? 'Equipment' : type[0].toUpperCase() + type.slice(1);
  const rows = isEquipment ? state.equipment.map(([name, category, stock, rate]) => `<tr><td><strong>${name}</strong><small>${category}</small></td><td>${stock} units</td><td>${peso(rate)} / day</td><td><span class="status confirmed">Available</span></td></tr>`).join('') : state.bookings.map((b) => `<tr><td><strong>${b.name}</strong><small>${b.customer}</small></td><td>${b.date}</td><td>${peso(b.total)}</td><td><span class="status ${statusClass(b.status)}">${b.status}</span></td></tr>`).join('');
  return `<div class="page-intro"><div><p class="eyebrow">Rental operations</p><h2>${title}</h2><p class="muted">${isEquipment ? 'Keep your inventory and availability in one place.' : 'Track every event from quote to completion.'}</p></div><button class="btn btn-primary" data-action="new-booking">+ New ${isEquipment ? 'equipment' : 'booking'}</button></div><div class="toolbar"><input class="search" id="table-search" type="search" placeholder="Search ${title.toLowerCase()}…" aria-label="Search ${title.toLowerCase()}"><select class="btn btn-secondary" aria-label="Filter status"><option>All statuses</option><option>Confirmed</option><option>Pending</option><option>Completed</option></select></div><section class="panel table-wrap"><table><thead><tr><th>${isEquipment ? 'Item' : 'Booking'}</th><th>${isEquipment ? 'Stock' : 'Rental dates'}</th><th>${isEquipment ? 'Daily rate' : 'Total'}</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function render() {
  const titles = { dashboard: 'Dashboard', equipment: 'Equipment', bookings: 'Bookings', calendar: 'Calendar', customers: 'Customers', admin: 'Admin panel', settings: 'Settings' };
  $('#page-title').textContent = titles[state.view] || 'Dashboard';
  $('#main-content').innerHTML = state.view === 'dashboard' ? dashboard() : ['equipment', 'bookings'].includes(state.view) ? listView(state.view) : state.view === 'admin' ? adminPanel() : `<div class="page-intro"><div><p class="eyebrow">RentReady</p><h2>${titles[state.view]}</h2><p class="muted">This view is ready for your workspace data.</p></div></div><section class="panel empty">No records to show yet.</section>`;
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.view === state.view));
  document.querySelectorAll('[data-view]').forEach((item) => item.onclick = (event) => { event.preventDefault(); state.view = item.dataset.view; render(); closeMenu(); });
  const search = $('#table-search');
  if (search) search.oninput = () => document.querySelectorAll('tbody tr').forEach((row) => { row.hidden = !row.textContent.toLowerCase().includes(search.value.toLowerCase()); });
}

function adminPanel() {
  return `<div class="page-intro"><div><p class="eyebrow">Workspace administration</p><h2>Admin panel</h2><p class="muted">Manage access and keep your rental team aligned.</p></div><button class="btn btn-primary" data-action="invite-staff">+ Invite staff</button></div><div class="admin-grid"><section class="panel"><div class="panel-head"><h2>Team members</h2><span class="muted">3 members</span></div><div class="member-list"><div class="member-row"><span class="avatar">VM</span><div><strong>Vince Mariano</strong><small>vince@rentready.ph · You</small></div><span class="role-badge">Admin</span></div><div class="member-row"><span class="avatar blue">JR</span><div><strong>Jessa Reyes</strong><small>jessa@rentready.ph</small></div><select aria-label="Jessa Reyes role"><option>Employee</option><option>Admin</option></select></div><div class="member-row"><span class="avatar gold">AC</span><div><strong>Anton Cruz</strong><small>anton@rentready.ph</small></div><select aria-label="Anton Cruz role"><option>Employee</option><option>Admin</option></select></div></div></section><section class="panel"><div class="panel-head"><h2>Workspace settings</h2></div><div class="settings-list"><div><strong>Business profile</strong><small>RentReady Events PH</small><button class="btn btn-ghost">Edit</button></div><div><strong>Booking approvals</strong><small>Require admin approval before confirmation</small><label class="switch"><input type="checkbox" checked><span></span></label></div><div><strong>Employee permissions</strong><small>Manage equipment and draft bookings</small><button class="btn btn-ghost">Configure</button></div></div></section></div><section class="panel admin-activity"><div class="panel-head"><h2>Admin activity</h2><a href="#">View audit log →</a></div><div class="activity"><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Role updated</strong> · Jessa Reyes is now an Employee</p><small>Today at 10:24 AM</small></div></div><div class="activity-item"><span class="activity-dot"></span><div><p><strong>Workspace settings changed</strong> · Booking approvals enabled</p><small>Yesterday at 3:18 PM</small></div></div></div></section>`;
}

function showApp() { $('#auth-screen').hidden = true; $('#sidebar').hidden = false; $('.app-shell').hidden = false; $('.admin-only').hidden = state.role !== 'admin'; $('#sign-out').hidden = false; render(); }
function showAuth() { state.authenticated = false; $('#auth-screen').hidden = false; $('#sidebar').hidden = true; $('.app-shell').hidden = true; }
async function applyProfileRole(user) {
  state.user = user;
  if (!supabase || !user) return;
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  state.role = data?.role || (user.app_metadata?.role === 'admin' || user.user_metadata?.role === 'admin' ? 'admin' : 'employee');
}

function showToast(message) { const node = document.createElement('div'); node.className = 'toast'; node.textContent = message; $('#toast-region').append(node); setTimeout(() => node.remove(), 3200); }
function openBooking() {
  $('#app-dialog').innerHTML = `<div class="dialog-head"><p class="eyebrow">Create a rental</p><h2 id="dialog-title">New booking</h2></div><form class="dialog-form" id="booking-form"><label class="field">Event name<input name="name" required placeholder="e.g. Santos Wedding Reception"></label><label class="field">Customer<input name="customer" required placeholder="Customer or business name"></label><label class="field">Event date<input name="date" type="date" required></label><label class="field">Estimated total<input name="total" type="number" min="0" required placeholder="0"></label><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-dialog>Cancel</button><button class="btn btn-primary">Create booking</button></div></form>`;
  $('#app-dialog').showModal();
  $('#booking-form').onsubmit = (event) => { event.preventDefault(); const data = new FormData(event.currentTarget); state.bookings.unshift({ name: data.get('name'), customer: data.get('customer'), date: new Date(`${data.get('date')}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }), status: 'Pending', total: Number(data.get('total')) || 0 }); $('#app-dialog').close(); state.view = 'dashboard'; render(); showToast('Booking created successfully'); };
}
function closeMenu() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); $('#menu-toggle').setAttribute('aria-expanded', 'false'); }

$('#today-label').textContent = 'Dec 21, 2026';
$('#menu-toggle').onclick = () => { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('open'); $('#menu-toggle').setAttribute('aria-expanded', $('#sidebar').classList.contains('open')); };
$('#scrim').onclick = closeMenu;
document.addEventListener('click', (event) => { if (event.target.closest('[data-action="new-booking"]')) openBooking(); if (event.target.closest('[data-close-dialog]')) $('#app-dialog').close(); if (event.target.closest('#reset-data')) showToast('No local booking data to clear'); if (event.target.closest('[data-action="invite-staff"]')) showToast('Invitation flow is ready to connect to your auth provider'); });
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
  showApp();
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
  showApp();
  supabase.auth.onAuthStateChange((_event, session) => { if (!session) showAuth(); });
}

bootstrapAuth();
