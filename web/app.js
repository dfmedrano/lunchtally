import { connect, demoEmployees } from './api.js';
import { startScanner } from './scanner.js';
import { loadSession, parseProviderLink, saveSession } from './session.js';
import { errorText, language, pesos, text } from './text.js';

const root = document.getElementById('app');
let session = null;
let service = null;
let info = null;

// Each screen can leave something running (the camera, a key listener). It's stopped on the way out.
let leaveScreen = () => {};
let screenId = 0;

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, '');
    else if (value !== false && value != null) element.setAttribute(name, value);
  }
  element.append(...children.flat().filter((child) => child != null && child !== false));
  return element;
}

function show(name, ...children) {
  leaveScreen();
  leaveScreen = () => {};
  screenId += 1;
  const heading = h('section', { class: `screen ${name}`, tabindex: '-1' }, ...children);
  root.replaceChildren(heading);
  heading.focus({ preventScroll: true });
  return screenId;
}

/** Runs `work`, unless the person has already moved to another screen when it finishes. */
async function whileOn(id, work, onError) {
  try {
    const result = await work();
    return id === screenId ? result : undefined;
  } catch (error) {
    if (id === screenId) onError(error.code || 'unexpected');
    return undefined;
  }
}

const button = (label, onclick, kind = 'primary') =>
  h('button', { type: 'button', class: kind, onclick }, label);

const topBar = (title, onclose) => h('header', { class: 'bar' },
  h('h1', {}, title),
  h('button', { type: 'button', class: 'icon', 'aria-label': text.close, onclick: onclose }, '✕'));

/** A button that asks once more before cancelling, so a stray tap doesn't lose a sale. */
function cancelButton(label, onconfirm) {
  let sure = false;
  const element = button(label, () => {
    if (sure) {
      element.disabled = true;
      onconfirm(element);
      return;
    }
    sure = true;
    element.textContent = text.cancelSure;
    element.classList.add('sure');
  }, 'quiet');
  return element;
}

// The phone's back button always returns to the home screen.
function enterFlow() {
  if (history.state !== 'flow') history.pushState('flow', '');
}

function goHome() {
  if (history.state === 'flow') history.back();
  else showHome();
}

// ---------------------------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------------------------

function showWelcome(errorCode) {
  show('welcome',
    guava(),
    h('h1', {}, 'Lunchtally'),
    h('p', { class: 'lead' }, text.tagline),
    errorCode && h('p', { class: 'error', role: 'alert' }, errorText(errorCode)),
    h('div', { class: 'actions' },
      button(text.scanMyCard, showCardScan),
      h('p', { class: 'hint' }, text.scanMyCardHelp),
      button(text.tryDemo, () => start({ demo: true }), 'quiet')));
}

function showCardScan() {
  scanScreen(text.scanMyCard, text.pointAtCard, () => showWelcome(), (code) => {
    const found = parseProviderLink(code);
    if (found) start(found);
    else showWelcome('not-a-card');
  });
}

async function start(newSession) {
  session = newSession;
  service = connect(session);
  const id = show('loading', h('p', { role: 'status' }, text.loading));
  const answer = await whileOn(id, () => service.provider(), (code) => {
    // A provider who was removed has to start over; a bad connection only needs another try.
    if (code === 'provider-not-found') {
      saveSession(null);
      showWelcome(code);
      return;
    }
    show('problem',
      h('p', { class: 'error', role: 'alert' }, errorText(code)),
      button(text.tryAgain, () => start(newSession)));
  });
  if (!answer) return;
  info = answer;
  saveSession(session);
  showHome();
}

function showHome() {
  const summary = h('span', {}, '');
  const total = h('strong', {}, '');
  const id = show('home',
    session.demo && h('p', { class: 'demo' }, text.demo),
    h('h1', {}, 'Lunchtally'),
    h('p', { class: 'provider' }, info.provider),
    info.company && h('p', { class: 'company' }, info.company),
    h('button', { type: 'button', class: 'scan', onclick: scanBadge },
      guava(), h('span', {}, text.scanBadge)),
    h('button', { type: 'button', class: 'today-link', onclick: showToday },
      h('span', {}, text.today), summary, total));
  whileOn(id, () => service.today(), () => {}).then((answer) => {
    if (!answer) return;
    summary.textContent = text.purchases(answer.purchases.length);
    total.textContent = pesos(sum(answer.purchases));
  });
}

function scanBadge() {
  enterFlow();
  if (session.demo) {
    show('pick',
      topBar(text.scanBadge, goHome),
      h('p', { class: 'hint' }, text.pickBadge),
      demoEmployees.map((employee) =>
        h('button', { type: 'button', class: 'badge', onclick: () => findEmployee(employee.badge) },
          h('strong', {}, employee.name), h('span', {}, text.number(employee.number)))));
    return;
  }
  scanScreen(text.scanBadge, text.pointAtBadge, goHome, findEmployee);
}

async function scanScreen(title, help, onclose, oncode) {
  const video = h('video', { playsinline: true, muted: true, 'aria-hidden': 'true' });
  video.muted = true;
  const message = h('p', { class: 'help', role: 'status' }, help);
  const id = show('scanner', video, topBar(title, onclose), h('div', { class: 'frame' }), message);

  let done = false;
  try {
    const stop = await startScanner(video, (code) => {
      if (done) return;
      done = true;
      navigator.vibrate?.(60);
      oncode(code);
    });
    if (id === screenId) leaveScreen = stop;
    else stop();
  } catch {
    if (id === screenId) message.textContent = errorText('camera');
  }
}

async function findEmployee(badge) {
  const id = show('loading', h('p', { role: 'status' }, text.loading));
  const answer = await whileOn(id, () => service.employee(badge), (code) => {
    show('problem',
      topBar(text.scanBadge, goHome),
      h('p', { class: 'error', role: 'alert' }, errorText(code)),
      button(text.tryAgain, code === 'employee-not-found' ? scanBadge : () => findEmployee(badge)));
  });
  if (!answer) return;
  // The id is created once per purchase, so saving again after a bad connection is safe.
  showAmount({ badge, employee: answer.employee, earlier: answer.purchases, cents: 0,
    id: newId() });
}

function showAmount(purchase) {
  const amount = h('output', { class: 'amount', 'aria-label': text.amount });
  const note = h('p', { class: 'note', role: 'status' });
  const next = button(text.next, () => showConfirm(purchase));

  // Digits fill from the cents, like a card terminal: 4, 5, 0, 0 becomes 45.00.
  function press(key) {
    const cents = key === 'erase'
      ? Math.floor(purchase.cents / 10)
      : Number(`${purchase.cents}${key}`);
    const tooHigh = cents > info.maxCents;
    if (!tooHigh) purchase.cents = cents;
    note.textContent = tooHigh ? text.max(pesos(info.maxCents)) : '';
    update();
  }
  function update() {
    amount.textContent = pesos(purchase.cents);
    amount.classList.toggle('empty', purchase.cents === 0);
    next.disabled = purchase.cents === 0;
  }

  const earlier = purchase.earlier.map((item) => `${pesos(item.cents)} (${item.time})`).join(', ');
  show('enter',
    topBar(purchase.employee.name, goHome),
    h('p', { class: 'number' }, text.number(purchase.employee.number)),
    earlier && h('p', { class: 'earlier' }, text.alreadyToday(earlier)),
    amount, note,
    h('div', { class: 'keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'erase']
      .map((key) => h('button', {
        type: 'button',
        'aria-label': key === 'erase' && text.erase,
        onclick: () => press(key),
      }, key === 'erase' ? '⌫' : key))),
    next);
  update();

  const onkeydown = (event) => {
    if (/^\d$/.test(event.key)) press(event.key);
    if (event.key === 'Backspace') press('erase');
  };
  document.addEventListener('keydown', onkeydown);
  leaveScreen = () => document.removeEventListener('keydown', onkeydown);
}

/** Made to be turned around, so the employee sees the amount before it's saved. */
function showConfirm(purchase) {
  const problem = h('p', { class: 'error', role: 'alert' });
  const save = button(text.save, async () => {
    save.disabled = true;
    fix.disabled = true;
    save.textContent = text.saving;
    problem.textContent = '';
    const answer = await whileOn(id, () => service.save({
      badge: purchase.badge, cents: purchase.cents, id: purchase.id,
    }), (code) => {
      problem.textContent = errorText(code === 'no-connection' ? 'save-unsure' : code);
      save.textContent = text.save;
      save.disabled = false;
      // After a lost answer the purchase may already exist, so its amount can't change.
      fix.disabled = code === 'no-connection';
    });
    if (answer) showSaved(answer.purchase);
  });
  const fix = button(text.fix, () => showAmount(purchase), 'quiet');
  const id = show('confirm',
    h('h1', {}, text.isThisRight(purchase.employee.name.split(' ')[0])),
    h('p', { class: 'amount' }, pesos(purchase.cents)),
    h('p', {}, text.at(info.provider)),
    h('p', { class: 'hint' }, text.payroll),
    problem,
    h('div', { class: 'actions' }, save, fix));
}

function showSaved(purchase) {
  const problem = h('p', { class: 'error', role: 'alert' });
  const cancel = cancelButton(text.cancel, async (element) => {
    const answer = await whileOn(id, () => service.cancel(purchase.id), (code) => {
      problem.textContent = errorText(code);
      element.disabled = false;
    });
    if (answer) showCancelled();
  });
  const id = show('saved',
    h('p', { class: 'check', 'aria-hidden': 'true' }, '✓'),
    h('h1', { role: 'status' }, text.saved),
    h('p', { class: 'amount' }, pesos(purchase.cents)),
    h('p', {}, purchase.name),
    h('p', { class: 'number' }, `${text.number(purchase.number)}, ${purchase.time}`),
    problem,
    h('div', { class: 'actions' },
      button(text.another, scanBadge), cancel, button(text.back, goHome, 'quiet')));
}

function showCancelled() {
  show('problem',
    h('h1', { role: 'status' }, text.cancelled),
    h('p', {}, text.cancelledHelp),
    h('div', { class: 'actions' },
      button(text.another, scanBadge), button(text.back, goHome, 'quiet')));
}

async function showToday() {
  enterFlow();
  const list = h('div', { class: 'list' }, h('p', { role: 'status' }, text.loading));
  const leave = button(session.demo ? text.leaveDemo : text.changeProvider, () => {
    saveSession(null);
    session = null;
    goHome();
  }, 'quiet');
  const id = show('today', topBar(text.today, goHome), list, leave);
  const fail = (code) => list.replaceChildren(
    h('p', { class: 'error', role: 'alert' }, errorText(code)), button(text.tryAgain, showToday));

  const answer = await whileOn(id, () => service.today(), fail);
  if (!answer) return;
  const purchases = [...answer.purchases].reverse();
  if (!purchases.length) {
    list.replaceChildren(h('p', {}, text.noPurchases));
    return;
  }
  list.replaceChildren(
    h('p', { class: 'total' },
      h('span', {}, text.purchases(purchases.length)), h('strong', {}, pesos(sum(purchases)))),
    h('ul', {}, purchases.map((purchase) => h('li', {},
      h('div', {}, h('strong', {}, purchase.name), h('span', {}, purchase.time)),
      h('strong', {}, pesos(purchase.cents)),
      cancelButton(text.cancelShort, async () => {
        const cancelled = await whileOn(id, () => service.cancel(purchase.id), fail);
        if (cancelled) showToday();
      })))));
}

// ---------------------------------------------------------------------------------------------
// Bits
// ---------------------------------------------------------------------------------------------

const sum = (purchases) => purchases.reduce((total, purchase) => total + purchase.cents, 0);

const newId = () => (crypto.randomUUID
  ? crypto.randomUUID()
  : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')).join(''));

/** A sliced guava: thin skin, pale flesh, and small seeds packed around the pink center. */
function guava() {
  const template = document.createElement('template');
  const seeds = [[17, 59, 0], [20, 68, 9], [23, 77, 3]].map(([count, radius, turn]) =>
    Array.from({ length: count }, (_, i) => {
      // A little unevenness, always the same, so it looks grown and not printed.
      const angle = (360 / count) * i + turn + Math.sin(i * 5) * 4;
      const distance = radius + Math.cos(i * 7) * 2.5;
      return `<ellipse rx="2.300" ry="3" transform="rotate(${angle}) translate(0 -${distance})"/>`;
    }).join('')).join('');
  template.innerHTML = `<svg class="guava" viewBox="-120 -120 240 240" aria-hidden="true">
    <circle r="118" fill="#a8bd3f"/><circle r="112" fill="#fbd3cd"/>
    <circle r="87" fill="#f27a89"/><g fill="#fdf0c4">${seeds}</g></svg>`;
  return template.content.firstChild;
}

// ---------------------------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------------------------

/** Opens the provider's link if there's one, and takes the code out of the address bar. */
function openLink() {
  const found = parseProviderLink(location.hash);
  if (!found) return false;
  history.replaceState(null, '', location.pathname + location.search);
  start(found);
  return true;
}

document.documentElement.lang = language;
window.addEventListener('hashchange', openLink);
window.addEventListener('popstate', () => {
  if (parseProviderLink(location.hash)) return;
  if (session && info) showHome();
  else showWelcome();
});

if (!openLink()) {
  const saved = loadSession();
  if (saved) start(saved);
  else showWelcome();
}
