// The one <dialog>: forms with Save/Cancel (openDialog) and bottom sheets (openSheet).
// Must not import app.js: it re-renders through ui/store.js.
import { $, esc, toast } from './dom.js';
import { save, rerender } from './store.js';

const dlg = $('#dlg');
const dlgForm = $('#dlg-form');

function show(sheet) {
  if (dlg.open) dlg.close();
  dlg.classList.toggle('sheet', sheet);
  dlg.showModal();
}

// opts: { title, body, saveLabel, onSave(form) -> string|{field,msg}|void, onDelete?, deleteLabel?, deleteClass?, onReady?(form) }
// deleteClass: the classes of the delete-slot button (default "btn danger"; e.g. "btn" for a reset).
export function openDialog(opts) {
  dlgForm.innerHTML = `
    <h3>${esc(opts.title)}</h3>
    ${opts.body}
    <div class="dlg-actions">
      ${opts.onDelete ? `<button type="button" class="${opts.deleteClass || 'btn danger'}" data-act="delete">${esc(opts.deleteLabel || 'Delete')}</button><span class="spacer"></span>` : ''}
      <button type="button" class="btn" data-act="cancel">Cancel</button>
      <button type="submit" class="btn primary">${opts.saveLabel || 'Save'}</button>
    </div>`;
  dlgForm.onsubmit = (e) => {
    e.preventDefault();
    dlgForm.querySelectorAll('.err').forEach((el) => (el.textContent = ''));
    const err = opts.onSave(dlgForm);
    if (err) {
      const fieldName = typeof err === 'object' ? err.field : '';
      const msg = typeof err === 'object' ? err.msg : err;
      const slot = dlgForm.querySelector(`[data-err="${fieldName}"]`) || dlgForm.querySelector('.err');
      if (slot) slot.textContent = msg;
      else toast(msg);
      return;
    }
    dlg.close();
    save();
    rerender();
  };
  dlgForm.querySelector('[data-act="cancel"]').onclick = () => dlg.close();
  const del = dlgForm.querySelector('[data-act="delete"]');
  if (del) {
    del.onclick = () => {
      if (opts.onDelete() === false) return;
      dlg.close();
      save();
      rerender();
    };
  }
  opts.onReady?.(dlgForm);
  show(false);
  const first = dlgForm.querySelector('input:not([type="radio"]), select');
  if (first && !('ontouchstart' in window)) first.focus();
}

// A bottom sheet without a Save button. opts: { title, body, onReady?(form) }
export function openSheet(opts) {
  dlgForm.innerHTML = `
    <h3>${esc(opts.title)}</h3>
    ${opts.body}
    <div class="dlg-actions"><button type="button" class="btn" data-act="cancel">Close</button></div>`;
  dlgForm.onsubmit = (e) => e.preventDefault();
  dlgForm.querySelector('[data-act="cancel"]').onclick = () => dlg.close();
  opts.onReady?.(dlgForm);
  show(true);
}

export function closeDialog() {
  dlg.close();
}

export const dialogOpen = () => dlg.open;
