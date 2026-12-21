// Boot, routing, render dispatch and global listeners.
import * as L from './logic.js';
import { $, periodName, toast, download } from './ui/dom.js';
import { budget, viewPeriod, setViewPeriod, save, refreshAuto, setRenderer, loadProblem, unreadableData, dismissLoadProblem, eraseUnreadable } from './ui/store.js';
import { dialogOpen } from './ui/dialog.js';
import { openTransaction, openAccount, openCategory, openRecurring, openReminder, reminderCalendar, openBudgetSettings } from './ui/forms.js';
import { openSwitcher } from './ui/switcher.js';
import { renderHome } from './ui/views/home.js';
import { renderActivity } from './ui/views/activity.js';
import { renderInsights } from './ui/views/insights.js';
import { renderPlan, backupAction, importFile, deleteActiveBudget } from './ui/views/plan.js';

const view = $('#view');
const dlg = $('#dlg');
const TABS = ['overview', 'transactions', 'charts', 'plan'];
const VIEWS = { overview: renderHome, transactions: renderActivity, charts: renderInsights, plan: renderPlan };
let tab = 'overview';

// ---------- Render & routing ----------

function render() {
  hideTip();
  const b = budget();
  const periodTab = tab !== 'plan';
  $('#budget-name').textContent = b.name;
  $('#switcher-btn').setAttribute('aria-label', `Budget: ${b.name}. Switch budget`);
  $('#period-label').textContent = periodTab ? periodName(b, viewPeriod) : 'Plan';
  $('#prev-period').style.visibility = periodTab ? 'visible' : 'hidden';
  $('#next-period').style.visibility = periodTab ? 'visible' : 'hidden';
  $('#add-tx').hidden = !(tab === 'overview' || tab === 'transactions');
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  VIEWS[tab](view);
  if (loadProblem) view.insertAdjacentHTML('afterbegin', loadNotice());
}

// ---------- Unreadable saved data (shown on every tab until handled) ----------

function loadNotice() {
  const copied = loadProblem.kind === 'set-aside';
  const msg = copied
    ? "Saved data couldn't be read, so the app started fresh. A copy was kept on this phone."
    : "Saved data couldn't be read, and the phone is too full to keep a copy. Nothing is saved until you export it or erase it.";
  const buttons = copied
    ? '<button class="btn" data-load="export">Export the copy</button><button class="btn" data-load="dismiss">OK</button>'
    : '<button class="btn primary" data-load="export">Export it</button><button class="btn danger" data-load="erase">Erase it</button>';
  return `<div class="card notice" role="alert"><p class="note bad">&#9888; ${msg}</p><div class="btn-row">${buttons}</div></div>`;
}

function loadAction(kind) {
  if (kind === 'export') return download(`budget-unreadable-${L.todayISO()}.json`, 'application/json', unreadableData() ?? '');
  if (kind === 'dismiss') dismissLoadProblem();
  if (kind === 'erase') {
    if (!confirm('Erase the unreadable data? Export it first if you might want it.')) return;
    eraseUnreadable();
    toast('Unreadable data erased.');
  }
  render();
}

function route() {
  const h = location.hash.slice(1);
  tab = TABS.includes(h) ? h : 'overview';
  render();
  window.scrollTo(0, 0);
}

// ---------- Tooltip (charts) ----------

const tip = $('#tip');
function showTip(el, x, y) {
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const w = tip.offsetWidth;
  const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(8, y - tip.offsetHeight - 12)}px`;
  document.querySelectorAll('.hit.on').forEach((n) => n.classList.remove('on'));
  if (el.classList.contains('hit')) el.classList.add('on');
}
function hideTip() {
  tip.hidden = true;
  document.querySelectorAll('.hit.on').forEach((n) => n.classList.remove('on'));
}

// ---------- Events ----------

view.addEventListener('click', (e) => {
  const t = e.target.closest('button, [data-tip]');
  if (!t) {
    hideTip();
    return;
  }
  const d = t.dataset;
  const b = budget();
  if (d.tip) {
    const r = t.getBoundingClientRect();
    showTip(t, r.left + r.width / 2, r.top);
    return;
  }
  if (d.tx) {
    const tx = b.transactions.find((x) => x.id === d.tx);
    // Goal money (save/withdraw) gets its own screens later; the dialog edits income and expenses.
    if (tx && (tx.type === 'income' || tx.type === 'expense')) openTransaction(tx);
    return;
  }
  if (d.acc) return openAccount(L.accountById(b, d.acc));
  if (d.cat) return openCategory(L.categoryById(b, d.cat));
  if (d.rec) return openRecurring(L.recurringById(b, d.rec));
  if (d.rem) return openReminder(b.reminders.find((x) => x.id === d.rem));
  if (d.up || d.down) {
    L.moveAccount(b, d.up || d.down, d.up ? -1 : 1);
    save();
    return render();
  }
  if (d.cal) return reminderCalendar(b.reminders.find((x) => x.id === d.cal));
  if (d.dismiss) {
    b.reminders.find((x) => x.id === d.dismiss).dismissed = true;
    save();
    return render();
  }
  if (d.add === 'account') return openAccount(null);
  if (d.add === 'category-expense') return openCategory(null, 'expense');
  if (d.add === 'category-income') return openCategory(null, 'income');
  if (d.add === 'recurring') return openRecurring(null);
  if (d.add === 'reminder') return openReminder(null);
  if (d.budget === 'edit') return openBudgetSettings();
  if (d.budget === 'delete') return deleteActiveBudget();
  if (d.backup) return backupAction(d.backup);
  if (d.load) return loadAction(d.load);
});

view.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const t = e.target.closest('[data-tip]');
  if (t) showTip(t, e.clientX, e.clientY);
});
view.addEventListener('pointerout', (e) => {
  if (e.pointerType === 'mouse' && e.target.closest('[data-tip]')) hideTip();
});
window.addEventListener('scroll', hideTip, { passive: true });

$('#import-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) importFile(file);
});

$('#prev-period').onclick = () => {
  setViewPeriod(L.addMonths(viewPeriod, -1));
  render();
};
$('#next-period').onclick = () => {
  setViewPeriod(L.addMonths(viewPeriod, 1));
  render();
};
$('#switcher-btn').onclick = openSwitcher;
$('#add-tx').onclick = () => openTransaction(null);
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) dlg.close(); // tap on backdrop
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => tab === 'charts' && render(), 150);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  refreshAuto();
  if (!dialogOpen()) render();
});

window.addEventListener('hashchange', route);

// ---------- Boot ----------

setRenderer(render);
refreshAuto();
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
