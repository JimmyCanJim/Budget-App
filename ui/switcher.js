// Budget switcher sheet and the interim "New budget" dialog (the setup wizard replaces it later).
import * as L from '../logic.js';
import { esc, field } from './dom.js';
import { root, budget, switchBudget, showCurrentPeriod, rerender } from './store.js';
import { openDialog, openSheet, closeDialog } from './dialog.js';

function openNewBudget() {
  openDialog({
    title: 'New budget',
    saveLabel: 'Create',
    body: `
      ${field('Name', `<input name="name" maxlength="40" placeholder="e.g. Trip, Side business">`, 'name')}
      <p class="small muted">A budget has its own accounts, categories and transactions. It starts with the Household categories, periods from the 1st and the income split on; change these in Plan.</p>`,
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the budget a name.' };
      L.addBudget(root, L.createBudget({ name }));
      showCurrentPeriod();
    },
  });
}

export function openSwitcher() {
  const current = budget();
  const rows = root.budgets
    .map((b) => {
      const open = b.id === current.id;
      return `<li><button type="button" class="set-row" data-switch="${esc(b.id)}"${open ? ' aria-current="true"' : ''}>
        <span class="budget-item"><span class="chip-dot" aria-hidden="true"></span>${esc(b.name)}</span>
        <span class="amt">${open ? 'Open' : ''}</span></button></li>`;
    })
    .join('');
  openSheet({
    title: 'Budgets',
    body: `<ul class="list budget-list">${rows}</ul>
      <div class="btn-row">
        <button type="button" class="btn primary" data-switcher="new">New budget</button>
        <button type="button" class="btn" data-switcher="manage">Manage budgets</button>
      </div>`,
    onReady(form) {
      form.querySelectorAll('[data-switch]').forEach(
        (btn) =>
          (btn.onclick = () => {
            closeDialog();
            if (btn.dataset.switch !== current.id) switchBudget(btn.dataset.switch);
            rerender();
          }),
      );
      form.querySelector('[data-switcher="new"]').onclick = openNewBudget;
      form.querySelector('[data-switcher="manage"]').onclick = () => {
        closeDialog();
        if (location.hash === '#plan') rerender();
        else location.hash = '#plan';
      };
    },
  });
}
