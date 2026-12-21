// Setup wizard (plan D10) in the full-screen <dialog id="wiz">. With no budgets yet (fresh
// install, Erase all) it must be finished or a backup restored: it cannot be dismissed. "New
// budget" in the switcher runs it from step 1 and it can be closed. The budget is built in
// memory and created in one go on the last step.
import * as L from '../logic.js';
import { $, esc, field, seg, toast, moneyParts } from './dom.js';
import { budget, addAndOpen, rerender, loadProblem } from './store.js';
import { accentPicker, dayGrid, startDayPreview, rulePicker, readRule, wireRulePicker } from './pickers.js';
import { loadNotice, loadAction } from './notice.js';

const wiz = $('#wiz');
const form = $('#wiz-form');
const STEPS = ['welcome', 'template', 'payday', 'split', 'accent', 'rule'];
const LAST = STEPS.length - 1;

let required = false;
let step = 0;
let draft = null;

function newDraft(template = 'household') {
  const t = L.TEMPLATES[template];
  return {
    template,
    name: t.name,
    nameEdited: false,
    startDay: 1,
    split: t.split,
    accounts: t.accounts.map((a) => ({ ...a })),
    accent: L.DEFAULT_ACCENT,
    rule: { ...L.DEFAULT_RULE },
  };
}

// ---------- Steps ----------

function accountRows() {
  const many = draft.accounts.length > 1;
  return draft.accounts
    .map((a, i) => {
      const label = esc(a.name.trim() || `account ${i + 1}`);
      return `<li class="acc-edit-row">
        <input data-acc-name value="${esc(a.name)}" maxlength="40" placeholder="Account name" aria-label="Account ${i + 1} name" autocomplete="off">
        ${draft.split ? `<span class="pct-box"><input data-acc-share inputmode="numeric" maxlength="3" value="${a.share}" aria-label="Share for ${label}">%</span>` : ''}
        ${many ? `<button type="button" class="icon-btn sm" data-wiz-remove="${i}" aria-label="Remove ${label}">&times;</button>` : ''}
      </li>`;
    })
    .join('');
}

const VIEWS = {
  welcome: () => ({
    title: 'Set up your budget',
    sub: 'Plan each pay period, see what is left, and keep separate budgets for home, a trip or a side business. Everything stays on this phone.',
    body: `<div class="wiz-art" aria-hidden="true">
        <span class="art-card" data-accent="emerald">💼</span><span class="art-card" data-accent="rose">✈️</span><span class="art-card" data-accent="ocean">🏠</span>
      </div>
      ${loadNotice()}
      <div class="wiz-actions">
        <button type="button" class="btn primary block" data-wiz="start">Set up a budget</button>
        <button type="button" class="btn block" data-wiz="restore">Restore a backup</button>
      </div>
      <p class="small muted wiz-note">Restore a backup file you exported from this app before.</p>`,
  }),
  template: () => ({
    title: 'What is this budget for?',
    sub: 'Pick a starting point. You can rename, add and remove categories later.',
    body: `<div class="tpl-grid" role="radiogroup" aria-label="Template">${L.TEMPLATE_KEYS.map((k) => {
      const t = L.TEMPLATES[k];
      return `<input type="radio" id="wtpl-${k}" name="wtemplate" value="${k}"${k === draft.template ? ' checked' : ''}>
        <label for="wtpl-${k}" class="tpl-card"><span class="tpl-icon" aria-hidden="true">${t.icon}</span>
        <span class="tpl-text"><span class="tpl-label">${esc(t.label)}</span><span class="tpl-blurb">${esc(t.blurb)}</span></span></label>`;
    }).join('')}</div>
      ${field('Budget name', `<input name="wname" maxlength="40" value="${esc(draft.name)}" autocomplete="off">`, 'wname')}`,
  }),
  payday: () => ({
    title: 'When does your month start?',
    sub: 'Pick your payday. Each period runs from this day to the day before it in the next month.',
    body: `${dayGrid('wday', draft.startDay)}<p class="wiz-preview" data-preview aria-live="polite">${esc(startDayPreview(draft.startDay))}</p>`,
  }),
  split: () => ({
    title: 'Split your income across accounts?',
    sub: draft.split
      ? 'Each period, income is shared out: first what each account’s categories need, then the rest by the % you set.'
      : 'One pot of money: income and spending are simply added up. Good for a trip or a side project.',
    body: `${seg('wsplit', draft.split ? 'on' : 'off', [
      ['on', 'Split it'],
      ['off', 'One pot'],
    ])}
      <h3 class="wiz-h3">Accounts</h3>
      <ul class="acc-edit">${accountRows()}</ul>
      ${draft.split ? '<p class="small" data-share-total aria-live="polite"></p>' : ''}
      <span class="err" data-err="accounts" role="alert"></span>
      <div><button type="button" class="btn" data-wiz="add-account">Add account</button></div>`,
  }),
  accent: () => {
    const [rands, cents] = moneyParts(0);
    return {
      title: 'Pick a colour',
      sub: 'It colours this budget’s summary card and buttons, so you can tell your budgets apart at a glance.',
      body: `<div class="hero hero-preview" data-accent="${draft.accent}" data-preview-hero aria-hidden="true">
          <span class="hero-label">${esc(draft.name.trim())}</span>
          <span class="hero-amount">${rands}<span class="hero-cents">${cents}</span></span>
          <span class="hero-sub">Left this period</span>
        </div>
        ${accentPicker('waccent', draft.accent)}`,
    };
  },
  rule: () => ({
    title: 'Choose a saving rule',
    sub: 'How your income divides between needs, wants and saving. It is a guide to compare against; change it any time in Plan.',
    body: rulePicker(draft.rule),
  }),
};

function frame(v) {
  const total = LAST;
  const dots =
    step > 0
      ? `<ol class="wiz-dots" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<li class="${i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}"></li>`).join('')}</ol>
         <span class="wiz-count">Step ${step} of ${total}</span>`
      : '';
  const close = required ? '' : '<button type="button" class="icon-btn wiz-close" data-wiz="close" aria-label="Close without creating a budget">&times;</button>';
  const first = step === (required ? 0 : 1);
  const foot =
    step === 0
      ? ''
      : `<footer class="wiz-foot">${first ? '<span></span>' : '<button type="button" class="btn" data-wiz="back">Back</button>'}
         <button type="submit" class="btn primary">${step === LAST ? 'Create budget' : 'Next'}</button></footer>`;
  return `<header class="wiz-head">${dots}<span class="spacer"></span>${close}</header>
    <div class="wiz-body"><h2 id="wiz-title" tabindex="-1">${esc(v.title)}</h2><p class="wiz-sub">${esc(v.sub)}</p>${v.body}</div>
    ${foot}`;
}

function go(n, dir = 'fwd') {
  step = Math.max(required ? 0 : 1, Math.min(LAST, n));
  form.innerHTML = frame(VIEWS[STEPS[step]]());
  form.querySelector('.wiz-body').dataset.dir = dir;
  form.dataset.step = STEPS[step];
  if (STEPS[step] === 'rule') wireRulePicker(form);
  if (STEPS[step] === 'split') updateShareTotal();
  if (wiz.open) form.querySelector('#wiz-title').focus({ preventScroll: true });
  form.querySelector('.wiz-body').scrollTop = 0;
}

// ---------- Reading and checking a step ----------

function readAccounts() {
  draft.accounts = [...form.querySelectorAll('.acc-edit-row')].map((row, i) => {
    const shareInput = row.querySelector('[data-acc-share]');
    const s = shareInput ? shareInput.value.trim() : String(draft.accounts[i].share);
    return { ...draft.accounts[i], name: row.querySelector('[data-acc-name]').value, share: s === '' ? 0 : Number(s) };
  });
}

function read() {
  const name = STEPS[step];
  if (name === 'template') draft.name = form.wname.value;
  if (name === 'payday') draft.startDay = Number(form.wday.value);
  if (name === 'split') readAccounts();
  if (name === 'accent') draft.accent = form.waccent.value;
  if (name === 'rule') draft.rule = readRule(form);
}

// [field, message] for the first problem on this step, or null.
function problem() {
  const name = STEPS[step];
  if (name === 'template' && !draft.name.trim()) return ['wname', 'Give the budget a name.'];
  if (name === 'split') {
    const msg = L.checkAccounts(draft.accounts, draft.split);
    if (msg) return ['accounts', msg];
  }
  if (name === 'rule') {
    const msg = L.checkRule(draft.rule);
    if (msg) return ['rule', msg];
  }
  return null;
}

function updateShareTotal() {
  const out = form.querySelector('[data-share-total]');
  if (!out) return;
  const total = [...form.querySelectorAll('[data-acc-share]')].reduce((s, i) => s + (Number(i.value.trim() || 0) || 0), 0);
  out.textContent = `Shares of what is left add up to ${total}%${total === 100 ? '.' : ' (they need to make 100%).'}`;
  out.classList.toggle('warn-text', total !== 100);
  out.hidden = false;
}

function next() {
  read();
  const p = problem();
  if (p) {
    const [fieldName, msg] = p;
    form.querySelector(`[data-err="${fieldName}"]`).textContent = msg;
    // The error replaces the running share total until the accounts are edited (one message).
    const total = fieldName === 'accounts' && form.querySelector('[data-share-total]');
    if (total) total.hidden = true;
    (form.querySelector(`[name="${fieldName}"]`) || form.querySelector('.acc-edit input, .rule-fields input'))?.focus();
    return;
  }
  if (step === LAST) finish();
  else go(step + 1, 'fwd');
}

function finish() {
  const b = L.createBudget({
    template: draft.template,
    name: draft.name.trim(),
    startDay: draft.startDay,
    split: draft.split,
    accent: draft.accent,
    rule: draft.rule,
    accounts: draft.accounts.map((a) => ({ name: a.name.trim(), share: a.share, expense: a.expense })),
  });
  if (!addAndOpen(b)) {
    // Not saved and not kept (save() has said why). The wizard stays open with the choices made:
    // with unreadable data in the way, its first step has the notice to export or erase it.
    if (required && loadProblem?.kind === 'unsaved') go(0, 'back');
    else form.querySelector('[data-err="rule"]').textContent = 'Not saved. Free up some space on your phone, then tap Create budget again.';
    return;
  }
  required = false;
  wiz.close();
  toast(`Created '${b.name}'.`);
  if (location.hash && location.hash !== '#overview') location.hash = '#overview';
  else rerender();
}

// ---------- Events ----------

form.addEventListener('submit', (e) => {
  e.preventDefault();
  next();
});

form.addEventListener('click', (e) => {
  const t = e.target.closest('[data-wiz], [data-wiz-remove], [data-load]');
  if (!t) return;
  if (t.dataset.load) {
    if (loadAction(t.dataset.load) && t.dataset.load !== 'export') go(step, 'none');
    return;
  }
  if (t.dataset.wizRemove !== undefined) {
    readAccounts();
    draft.accounts.splice(Number(t.dataset.wizRemove), 1);
    go(step, 'none');
    return;
  }
  const act = t.dataset.wiz;
  if (act === 'start') go(1, 'fwd');
  else if (act === 'restore') $('#import-file').click();
  else if (act === 'back') {
    read();
    go(step - 1, 'back');
  } else if (act === 'close') wiz.close();
  else if (act === 'add-account') {
    readAccounts();
    draft.accounts.push({ name: '', share: 0 });
    go(step, 'none');
    [...form.querySelectorAll('[data-acc-name]')].at(-1).focus();
  }
});

form.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'wtemplate') {
    const tpl = L.TEMPLATES[t.value];
    draft.template = t.value;
    if (!draft.nameEdited) form.wname.value = draft.name = tpl.name;
    draft.split = tpl.split;
    draft.accounts = tpl.accounts.map((a) => ({ ...a }));
  } else if (t.name === 'wday') {
    form.querySelector('[data-preview]').textContent = startDayPreview(Number(t.value));
  } else if (t.name === 'wsplit') {
    readAccounts();
    draft.split = t.value === 'on';
    // One pot hides the share boxes, so a share the user can no longer see or fix is made valid.
    if (!draft.split) draft.accounts = L.resetInvalidShares(draft.accounts);
    go(step, 'none');
    form.querySelector(`#wsplit-${t.value}`).focus();
  } else if (t.name === 'waccent') {
    form.querySelector('[data-preview-hero]').dataset.accent = t.value;
  }
});

form.addEventListener('input', (e) => {
  if (e.target.name === 'wname') draft.nameEdited = e.target.value.trim() !== '';
  if (e.target.closest('.acc-edit')) {
    form.querySelector('[data-err="accounts"]').textContent = '';
    updateShareTotal();
  }
  const err = e.target.closest('.field')?.querySelector('.err');
  if (err) err.textContent = '';
});

// Esc must not dismiss the required wizard. Browsers may skip a cancel event that has no user
// activation, so the close guard reopens it as well.
wiz.addEventListener('cancel', (e) => {
  if (required) e.preventDefault();
});
wiz.addEventListener('close', () => {
  if (required && !budget()) wiz.showModal();
});

// ---------- API ----------

export function openWizard({ required: mustFinish = false } = {}) {
  if (wiz.open) return;
  required = mustFinish;
  draft = newDraft();
  go(required ? 0 : 1, 'none');
  wiz.showModal();
}

// Called on every render: no budgets -> the wizard must be up; budgets again (a restore from the
// welcome step) -> the required wizard closes.
export function syncWizard() {
  if (!budget()) openWizard({ required: true });
  else if (wiz.open && required) {
    required = false;
    wiz.close();
  }
}

export const wizardOpen = () => wiz.open;
