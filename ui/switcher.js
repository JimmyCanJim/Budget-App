// Budget switcher sheet: open another budget, start a new one (setup wizard) or manage them in Plan.
import { esc } from './dom.js';
import { root, budget, switchBudget, rerender } from './store.js';
import { openSheet, closeDialog } from './dialog.js';
import { openWizard } from './wizard.js';

export function openSwitcher() {
  const current = budget();
  const rows = root.budgets
    .map((b) => {
      const open = b.id === current.id;
      return `<li><button type="button" class="set-row" data-switch="${esc(b.id)}"${open ? ' aria-current="true"' : ''}>
        <span class="budget-item"><span class="chip-dot" data-accent="${esc(b.settings.accent)}" aria-hidden="true"></span>${esc(b.name)}</span>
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
      form.querySelector('[data-switcher="new"]').onclick = () => {
        closeDialog();
        openWizard();
      };
      form.querySelector('[data-switcher="manage"]').onclick = () => {
        closeDialog();
        if (location.hash === '#plan') rerender();
        else location.hash = '#plan';
      };
    },
  });
}
