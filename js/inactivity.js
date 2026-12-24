export const timeouts = [5, 15, 30, 60];
export const minutesFor = (user) =>
  timeouts.includes(user?.user_metadata?.idle_minutes) ? user.user_metadata.idle_minutes : 15;

// Share only the last interaction time across tabs. Sync events never extend a session.
export function monitorIdle(user, expire, fresh = false) {
  const key = 'mrp:last:' + user.id;
  const warning = document.querySelector('#idle-warning');
  const limit = minutesFor(user) * 60000;
  let last = Number(localStorage.getItem(key)) || Date.now();
  let stopped = false;
  function touch() {
    last = Date.now();
    localStorage.setItem(key, String(last));
    warning.close();
  }
  if (fresh || !localStorage.getItem(key)) touch();
  function check() {
    if (stopped) return false;
    const shared = Number(localStorage.getItem(key));
    last = Math.max(shared, last);
    const left = last + limit - Date.now();
    if (left <= 0) {
      stop();
      expire();
      return false;
    }
    if (left <= 60000) {
      warning.querySelector('output').textContent = Math.ceil(left / 1000);
      if (!warning.open) warning.showModal();
    } else if (warning.open) warning.close();
    return true;
  }
  function interact(event) {
    const warned = warning.open;
    if (!check()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!warning.open || (!warned && Date.now() - last < limit)) touch();
  }
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'click'];
  for (const name of events) document.addEventListener(name, interact, true);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('storage', check);
  warning.oncancel = (e) => e.preventDefault();
  warning.querySelector('[data-stay]').onclick = () => {
    if (check()) touch();
  };
  warning.querySelector('[data-exit]').onclick = () => {
    stop();
    expire();
  };
  const timer = setInterval(check, 1000);
  function stop() {
    stopped = true;
    clearInterval(timer);
    for (const name of events) document.removeEventListener(name, interact, true);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
    window.removeEventListener('storage', check);
    warning.close();
  }
  check();
  return stop;
}
