// Unreadable saved data found at launch: the notice shown on every tab (and on the wizard's
// welcome step) until the user handles it.
import * as L from '../logic.js';
import { toast, download } from './dom.js';
import { loadProblem, unreadableData, dismissLoadProblem, eraseUnreadable } from './store.js';

export function loadNotice() {
  if (!loadProblem) return '';
  const copied = loadProblem.kind === 'set-aside';
  const msg = copied
    ? "Saved data couldn't be read, so the app started fresh. A copy was kept on this phone."
    : "Saved data couldn't be read, and the phone is too full to keep a copy. Nothing is saved until you export it or erase it.";
  const buttons = copied
    ? '<button type="button" class="btn" data-load="export">Export the copy</button><button type="button" class="btn" data-load="dismiss">OK</button>'
    : '<button type="button" class="btn primary" data-load="export">Export it</button><button type="button" class="btn danger" data-load="erase">Erase it</button>';
  return `<div class="card notice" role="alert"><p class="note bad">&#9888; ${msg}</p><div class="btn-row">${buttons}</div></div>`;
}

// Returns false when the user backed out of erasing.
export function loadAction(kind) {
  if (kind === 'export') {
    download(`budget-unreadable-${L.todayISO()}.json`, 'application/json', unreadableData() ?? '');
    return true;
  }
  if (kind === 'dismiss') dismissLoadProblem();
  if (kind === 'erase') {
    if (!confirm('Erase the unreadable data? Export it first if you might want it.')) return false;
    eraseUnreadable();
    toast('Unreadable data erased.');
  }
  return true;
}
