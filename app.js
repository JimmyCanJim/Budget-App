// Boot, routing, render dispatch and global listeners.
import * as L from './logic.js';
import { $, periodName } from './ui/dom.js';
import { budget, viewPeriod, setViewPeriod, save, refreshAuto, setRenderer } from './ui/store.js';
import { installTheme, applyAccent } from './ui/theme.js';
import { dialogOpen } from './ui/dialog.js';
import { loadNotice, loadAction } from './ui/notice.js';
import { openTransaction, openSpentThisPeriod, openAccount, openMove, openPeriodStart, openRingsCustomise, openCategory, openRecurring, openReminder, reminderCalendar, openBudgetSettings } from './ui/forms.js';
import { openSwitcher } from './ui/switcher.js';
import { syncWizard } from './ui/wizard.js';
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
  document.body.dataset.tab = tab; // styling hook: on Home the hero continues the header
  applyAccent(b?.settings.accent);
  syncWizard();
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const label = $('#period-label');
  if (!b) {
    // No budgets yet: the setup wizard covers the app.
    $('#budget-name').textContent = 'Budget';
    label.textContent = '';
    label.disabled = true;
    label.removeAttribute('aria-label');
    $('#add-tx').hidden = true;
    view.innerHTML = '';
    return;
  }
  const periodTab = tab !== 'plan';
  $('#budget-name').textContent = b.name;
  $('#switcher-btn').setAttribute('aria-label', `Budget: ${b.name}. Switch budget`);
  // On the period tabs the title is a button: tap it to move this period's start (payday early or late).
  label.textContent = periodTab ? periodName(b, viewPeriod) : 'Plan';
  label.disabled = !periodTab;
  if (periodTab) label.setAttribute('aria-label', `Period ${label.textContent}. Change when it starts`);
  else label.removeAttribute('aria-label');
  $('#prev-period').style.visibility = periodTab ? 'visible' : 'hidden';
  $('#next-period').style.visibility = periodTab ? 'visible' : 'hidden';
  $('#add-tx').hidden = !(tab === 'overview' || tab === 'transactions');
  VIEWS[tab](view);
  // Below the hero, which stays attached to the header.
  const hero = view.querySelector(':scope > .hero');
  if (hero) hero.insertAdjacentHTML('afterend', loadNotice());
  else view.insertAdjacentHTML('afterbegin', loadNotice());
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
    // Goal money (save/withdraw) gets its own screens later; moves have their own dialog.
    // An adjustment is edited through Spent this period, never as a transaction of its own.
    if (tx && L.isAdjustment(tx)) openSpentThisPeriod();
    else if (tx && (tx.type === 'income' || tx.type === 'expense')) openTransaction(tx);
    else if (tx?.type === 'move') openMove(tx);
    return;
  }
  if (d.move === 'new') return openMove(null);
  if (d.customise === 'rings') return openRingsCustomise();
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
  if (d.add === 'spent') return openSpentThisPeriod();
  if (d.add === 'recurring') return openRecurring(null);
  if (d.add === 'reminder') return openReminder(null);
  if (d.budget === 'edit') return openBudgetSettings();
  if (d.budget === 'delete') return deleteActiveBudget();
  if (d.backup) return backupAction(d.backup);
  if (d.load) {
    if (loadAction(d.load) && d.load !== 'export') render();
    return;
  }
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
$('#period-label').onclick = () => {
  if (budget() && tab !== 'plan') openPeriodStart();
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

installTheme();
setRenderer(render);
refreshAuto();
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
