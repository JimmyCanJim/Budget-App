// Saved data found at launch that needs the user: unreadable data (set aside, or kept in place on a
// full phone), or a set-aside copy that reads now and can be restored. The notice is shown on every
// tab (and on the wizard's welcome step) until the user handles it.
import * as L from '../logic.js';
import { esc, toast, download, longDate } from './dom.js';
import { loadProblem, unreadableData, dismissLoadProblem, eraseUnreadable, restoreRecoverable } from './store.js';

export function loadNotice() {
  if (!loadProblem) return '';
  if (loadProblem.kind === 'recoverable') {
    const when = loadProblem.date ? ` from ${esc(longDate(loadProblem.date))}` : '';
    return `<div class="card notice found" role="status"><p class="note">We found a saved copy of your data${when}. Restore it to carry on where you left off.</p>
      <div class="btn-row"><button type="button" class="btn primary" data-load="restore">Restore it</button><button type="button" class="btn" data-load="export">Export the copy</button></div></div>`;
  }
  const copied = loadProblem.kind === 'set-aside';
  const msg = copied
    ? "Saved data couldn't be read, so the app started fresh. A copy was kept on this phone."
    : "Saved data couldn't be read, and the phone is too full to keep a copy. Nothing is saved until you export it or erase it.";
  const buttons = copied
    ? '<button type="button" class="btn" data-load="export">Export the copy</button><button type="button" class="btn" data-load="dismiss">OK</button>'
    : '<button type="button" class="btn primary" data-load="export">Export it</button><button type="button" class="btn danger" data-load="erase">Erase it</button>';
  return `<div class="card notice" role="alert"><p class="note bad">&#9888; ${msg}</p><div class="btn-row">${buttons}</div></div>`;
}

// Returns false when the user backed out, or when the action re-rendered the app itself (restore).
export function loadAction(kind) {
  if (kind === 'export') {
    const name = loadProblem?.kind === 'recoverable' ? 'budget-saved-copy' : 'budget-unreadable';
    download(`${name}-${L.todayISO()}.json`, 'application/json', unreadableData() ?? '');
    return true;
  }
  if (kind === 'restore') {
    restoreRecoverable();
    return false;
  }
  if (kind === 'dismiss') dismissLoadProblem();
  if (kind === 'erase') {
    if (!confirm('Erase the unreadable data? Export it first if you might want it.')) return false;
    eraseUnreadable();
    toast('Unreadable data erased.');
  }
  return true;
}
