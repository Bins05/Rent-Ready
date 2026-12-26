import { escapeHtml as esc } from './inputs.js';
import {
  active,
  dashboardBookings,
  dashboardCollections,
  linkedBookings,
  slot,
  unresolved
} from './operations.js';
import { official } from './park.js';
import { peso } from './payments.js';

export const widgets = {
  metrics: 'Overview cards',
  upcoming: 'Upcoming bookings',
  balances: 'Balances',
  recent: 'Recent updates',
  stock: 'Equipment availability',
  charts: 'Monthly net collections'
};
export const widgetHidden = (state, key) =>
  state.user?.user_metadata?.hidden_widgets?.includes?.(key);
const amount = (cents) => peso(cents / 100);
const empty = (text) => `<p class="empty">${text}</p>`;
const panel = (title, content, link = '') =>
  `<section class="panel"><div class="panel-head"><h2>${title}</h2>${link}</div>${content}</section>`;

export function dashboardSummary(state, today) {
  const data = official(state);
  const { current, valueCents } = dashboardBookings(data.bookings, data.customers);
  const upcoming = current
    .filter((b) => active(b) && b.rawDate >= today)
    .sort((a, b) => a.rawDate.localeCompare(b.rawDate) || a.start.localeCompare(b.start));
  const scheduled = upcoming.filter((b) => b.rawDate === today);
  const free = state.venues.filter(
    (v) =>
      !state.bookings.some((b) => active(b) && b.rawDate === today && b.facility === v.name) &&
      !state.closures.some(
        (c) => (!c.facility || c.facility === v.name) && today >= c.starts && today <= c.ends
      )
  );
  const balances = linkedBookings(current, data.customers)
    .filter(unresolved)
    .sort((a, b) => a.rawDate.localeCompare(b.rawDate));
  const collections = state.role === 'admin' ? dashboardCollections(data, today) : null;
  return { current, upcoming, balances, scheduled, free: free.length, collections, valueCents };
}

function metric(title, value, note, view, day = '') {
  return `<button class="stat-card" data-view="${view}" data-jump="${day}">
    <span class="stat-top">${title}<span aria-hidden="true">↗</span></span>
    <strong class="stat-value${String(value).length > 10 ? ' compact' : ''}">${value}</strong><span class="stat-note">${note}</span></button>`;
}

function cards(state, summary, today, stock) {
  const { upcoming, scheduled, free, collections, valueCents } = summary;
  const pending = upcoming.filter((b) => b.status === 'Pending').length;
  const extras =
    state.role === 'admin'
      ? metric(
          'Net collected today',
          collections ? amount(collections.todayCents) : '—',
          'Receipts less refunds',
          'payments'
        ) + metric('Booking value', amount(valueCents), 'Confirmed & completed', 'bookings')
      : metric(
          'Equipment',
          stock.length,
          stock.filter((i) => i.left <= 2).length + ' low on stock',
          'equipment'
        ) +
        metric(
          'Customers',
          state.customers.filter((c) => !c.archived).length,
          'Active contacts',
          'customers'
        );
  return `<section class="stats-grid" aria-label="Overview">
    ${metric('Today’s bookings', scheduled.length, free + ' of ' + state.venues.length + ' facilities free', 'calendar', today)}
    ${metric('Upcoming', upcoming.length, pending + ' pending · incl. today', 'bookings')}
    ${extras}</section>`;
}

function bookingRow(b, balances) {
  const date = new Date(b.rawDate + 'T00:00:00');
  const due = b.paidCents === null ? 'Check payment' : amount(b.totalCents - b.paidCents) + ' due';
  return `<button class="booking-row" data-op="info" data-id="${esc(b.id)}">
    <time datetime="${esc(b.rawDate)}" aria-label="${esc(b.date)}">${date.toLocaleDateString('en-PH', { month: 'short' })}<strong>${date.getDate()}</strong></time>
    <span class="booking-copy"><strong>${esc(b.name)}</strong><small>${esc(b.customer)} · ${esc(b.facility)}</small><small>${esc(slot(b))} · ${date.getFullYear()}</small></span>
    ${balances ? `<strong class="amount-due">${due}</strong>` : `<span class="status ${esc(b.status.toLowerCase())}">${esc(b.status)}</span>`}
  </button>`;
}

function schedule(summary, tabs, selected, today) {
  const activeTab = tabs.includes(selected) ? selected : tabs[0];
  const balances = activeTab === 'balances';
  const rows =
    activeTab === 'recent'
      ? [...summary.current].sort((a, b) => (b.updated || '').localeCompare(a.updated || ''))
      : summary[activeTab];
  const labels = { upcoming: 'Upcoming', balances: 'Balances', recent: 'Recent' };
  const filters = tabs
    .map(
      (key) =>
        `<button data-op="dashboard-list" data-id="${key}" aria-pressed="${key === activeTab}">${labels[key]}</button>`
    )
    .join('');
  const total = summary.balances.reduce(
    (sum, b) => (b.paidCents === null ? sum : sum + b.totalCents - b.paidCents),
    0
  );
  const unknown = summary.balances.filter((b) => b.paidCents === null).length;
  const note =
    balances && rows.length
      ? `<div class="balance-note">${amount(total)} outstanding${unknown ? ' · ' + unknown + ' unverified' : ''}</div>`
      : '';
  const message = {
    upcoming: 'No upcoming bookings.',
    recent: 'No recent bookings.',
    balances: 'No outstanding balances.'
  };
  return panel(
    tabs.length > 1 ? 'Bookings' : widgets[activeTab],
    `${tabs.length > 1 ? `<div class="booking-filters" role="group" aria-label="Booking list">${filters}</div>` : ''}${note}
    ${
      rows
        .slice(0, 5)
        .map((b) => bookingRow(b, balances))
        .join('') || empty(message[activeTab])
    }`,
    `<a href="#" data-view="calendar" data-jump="${today}">Calendar →</a>`
  );
}

function inventory(stock) {
  const rows = stock
    .slice(0, 5)
    .map(
      (i) => `<div class="stock-row">
    <strong>${esc(i.name)}</strong><span class="${i.left <= 2 ? 'low' : ''}">${i.left} / ${i.stock} available</span>
    <meter aria-label="${esc(i.name)} available" min="0" max="${Math.max(1, i.stock)}" value="${i.left}"></meter>
  </div>`
    )
    .join('');
  return panel(
    'Equipment today',
    rows || empty('No equipment yet.'),
    '<a href="#" data-view="equipment">Inventory →</a>'
  );
}

function monthlyCollections(collections, today) {
  const [year, month] = today.split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 6 + i, 1));
    const key = date.toISOString().slice(0, 7);
    const label = date.toLocaleDateString('en-PH', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC'
    });
    return { key, label, net: collections.byMonth.get(key) ?? 0 };
  });
  const max = Math.max(1, ...months.map(({ net }) => Math.abs(net)));
  const bars = months
    .map(({ key, label, net }) => {
      return `<div class="bar${net < 0 ? ' negative' : ''}"><time datetime="${key}">${label}</time>
    <meter aria-hidden="true" min="0" max="${max}" value="${Math.abs(net)}"></meter><strong>${amount(net)}</strong></div>`;
    })
    .join('');
  return panel(
    'Monthly net collections',
    `<div class="collection-bars">${bars}<small>Current bookings linked to active customers.</small></div>`,
    '<a href="#" data-view="reports">Reports →</a>'
  );
}

export function dashboard(state, today, selected, capacityLeft) {
  const shown = (key) => !widgetHidden(state, key);
  const summary = dashboardSummary(state, today);
  const stock = state.equipment
    .map((i) => ({ ...i, left: capacityLeft(i, today) }))
    .sort((a, b) => a.left - b.left);
  const tabs = ['upcoming', 'balances', 'recent'].filter(shown);
  const name = String(state.user.user_metadata?.full_name || '')
    .trim()
    .split(' ')[0];
  const lists = tabs.length ? schedule(summary, tabs, selected, today) : '';
  const side = [
    shown('stock') && inventory(stock),
    shown('charts') && summary.collections && monthlyCollections(summary.collections, today)
  ]
    .filter(Boolean)
    .join('');
  const sections = [
    shown('metrics') && cards(state, summary, today, stock),
    (lists || side) &&
      `<div class="dashboard-grid">${lists}${side ? `<div class="dashboard-side">${side}</div>` : ''}</div>`
  ].filter(Boolean);
  return `<div class="dashboard"><div class="park-intro"><h2>Welcome back${name ? ', ' + esc(name) : ''}</h2>
  <img class="pasig-banner" src="/pasig.png" width="360" height="133" alt="Lungsod ng Pasig — Umaagos ang Pag-asa"></div>
  ${sections.join('') || '<button class="btn btn-secondary" data-op="wf-widgets">Choose dashboard widgets</button>'}</div>`;
}
