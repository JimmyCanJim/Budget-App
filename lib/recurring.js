// Recurring items, scheduled price changes and reminders. All functions take one budget.
import { pad2, monthKey, daysInMonth, monthRange, addDays } from './dates.js';
import { formatMoney } from './money.js';
import { uid } from './ids.js';

export function recurringById(b, id) {
  return b.recurring.find((r) => r.id === id) || null;
}

// The date a recurring item is charged in a month (day clamped to month length).
export function chargeDate(r, key) {
  return `${key}-${pad2(Math.min(r.day, daysInMonth(key)))}`;
}

// The latest not-yet-applied price-change reminder for r that is in effect on date.
function pendingChangeOn(b, r, date) {
  return (
    (b.reminders || [])
      .filter((m) => m.recurringId === r.id && m.newAmount && !m.applied && m.date <= date)
      .sort((a, c) => (a.date < c.date ? 1 : -1))[0] || null
  );
}

// Amount of a recurring item on a date, including scheduled price changes.
export function recurringAmountOn(b, r, date) {
  const change = pendingChangeOn(b, r, date);
  return change ? change.newAmount : r.amount;
}

function recurringNoteOn(b, r, date) {
  const change = pendingChangeOn(b, r, date);
  return change && change.newNote ? change.newNote : r.note;
}

// Adds a transaction for every recurring item whose day has arrived in each month
// from its start month up to today, unless that month was already generated.
// Calendar-month based whatever the budget's start day (plan D3).
// Uses the amount in effect on each charge date, so run this BEFORE applyReminders.
// Mutates the budget; returns the number of transactions added.
export function applyRecurring(b, today) {
  const currentKey = monthKey(today);
  let added = 0;
  for (const r of b.recurring) {
    if (!r.generated) r.generated = [];
    for (const key of monthRange(r.startMonth, currentKey)) {
      if (r.generated.includes(key)) continue;
      const date = chargeDate(r, key);
      if (date > today) continue;
      b.transactions.push({
        id: uid(),
        date,
        type: r.type,
        amount: recurringAmountOn(b, r, date),
        categoryId: r.categoryId,
        accountId: r.type === 'expense' ? r.accountId ?? null : null,
        goalId: null,
        note: recurringNoteOn(b, r, date),
        recurringId: r.id,
      });
      r.generated.push(key);
      added++;
    }
  }
  return added;
}

// Deletes a recurring item. Already-generated transactions stay (they are history);
// reminders linked to it become plain reminders.
export function deleteRecurring(b, id) {
  b.recurring = b.recurring.filter((r) => r.id !== id);
  for (const m of b.reminders) {
    if (m.recurringId === id) {
      m.recurringId = null;
      m.newAmount = null;
      m.newNote = null;
    }
  }
}

// Bakes due price changes into their recurring items. Run AFTER applyRecurring.
// Returns the reminders that were applied.
export function applyReminders(b, today) {
  const applied = [];
  const due = b.reminders
    .filter((m) => m.recurringId && m.newAmount && !m.applied && m.date <= today)
    .sort((a, c) => (a.date < c.date ? -1 : 1));
  for (const m of due) {
    const r = recurringById(b, m.recurringId);
    if (!r) continue;
    r.amount = m.newAmount;
    if (m.newNote) r.note = m.newNote;
    m.applied = true;
    applied.push(m);
  }
  return applied;
}

// Reminders to show on Home: not dismissed and inside their lead window.
export function visibleReminders(b, today) {
  return b.reminders
    .filter((m) => !m.dismissed && today >= addDays(m.date, -m.leadDays))
    .sort((a, c) => (a.date < c.date ? -1 : 1));
}

function icsText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// An all-day calendar event with an alert at 09:00 on the lead day (and on the day).
// The UID includes the budget id: a restored budget keeps its record ids, and the same UID in
// two budgets would make the calendar replace one event with the other.
export function toICS(b, m, now = new Date()) {
  const ymd = (iso) => iso.replace(/-/g, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Budget//Reminders//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${m.id}-${b.id}@budget-app`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ymd(m.date)}`,
    `DTEND;VALUE=DATE:${ymd(addDays(m.date, 1))}`,
    `SUMMARY:${icsText(m.title)}`,
  ];
  const desc = reminderDescription(b, m);
  if (desc) lines.push(`DESCRIPTION:${icsText(desc)}`);
  const alarm = (trigger) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(m.title)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  if (m.leadDays > 0) lines.push(...alarm(`-PT${m.leadDays * 24 - 9}H`));
  lines.push(...alarm('PT9H'));
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

// Human summary of what a reminder does, e.g. "YouTube Premium: R 39,00 → R 89,00".
export function reminderDescription(b, m) {
  const r = m.recurringId ? recurringById(b, m.recurringId) : null;
  if (r && m.newAmount) {
    const from = m.applied ? null : formatMoney(r.amount);
    const name = m.newNote && m.newNote !== r.note ? `${r.note || 'Bill'} → ${m.newNote}` : r.note || 'Recurring bill';
    return from ? `${name}: ${from} → ${formatMoney(m.newAmount)}` : `${name}: now ${formatMoney(m.newAmount)}`;
  }
  return m.amount ? `About ${formatMoney(m.amount)}` : '';
}
