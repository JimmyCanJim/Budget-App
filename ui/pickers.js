// Pickers shared by the setup wizard and the dialogs: accent and category colours, emoji,
// payday grid and the saving rule. Each returns HTML; wire*() attaches its behaviour.
import * as L from '../logic.js';
import { esc } from './dom.js';

// ---------- Accent (budget colour) ----------

export function accentPicker(name, value) {
  return `<div class="accent-grid" role="radiogroup" aria-label="Budget colour">${L.ACCENT_KEYS.map(
    (k) => `<label class="accent-opt" data-accent="${k}">
      <input type="radio" name="${name}" value="${k}"${k === value ? ' checked' : ''}>
      <span class="accent-chip" aria-hidden="true"></span><span class="accent-name">${esc(L.ACCENTS[k].name)}</span></label>`,
  ).join('')}</div>`;
}

// ---------- Category colour ----------

export function colorPicker(name, value) {
  return `<div class="swatch-row" role="radiogroup" aria-label="Colour">${L.CATEGORY_COLOR_KEYS.map(
    (k) => `<label class="swatch" data-color="${k}" title="${esc(L.CATEGORY_COLORS[k].name)}">
      <input type="radio" name="${name}" value="${k}"${k === value ? ' checked' : ''} aria-label="${esc(L.CATEGORY_COLORS[k].name)}">
      <span class="swatch-dot" aria-hidden="true"></span></label>`,
  ).join('')}</div>`;
}

// ---------- Emoji ----------

// A preview circle, a free-text input (kept to one grapheme) and a grid of suggestions.
export function emojiPicker(emoji, color) {
  return `<div class="field emoji-field">
    <span id="emoji-label">Icon</span>
    <div class="emoji-row">
      <span class="emoji-dot lg" data-color="${esc(color)}" data-emoji-preview aria-hidden="true">${esc(emoji)}</span>
      <input name="emoji" value="${esc(emoji)}" autocomplete="off" aria-labelledby="emoji-label" aria-describedby="emoji-help">
    </div>
    <span class="small muted" id="emoji-help">Pick one below, or type or paste any emoji.</span>
    <div class="emoji-grid" role="group" aria-label="Suggested icons">${L.EMOJI_SUGGESTIONS.map(
      (e) => `<button type="button" class="emoji-opt" data-emoji="${e}" aria-label="${e}" aria-pressed="${e === emoji}">${e}</button>`,
    ).join('')}</div>
  </div>`;
}

// onPick(emoji) runs whenever the icon changes (so callers can stop auto-suggesting).
export function wireEmojiPicker(form, onPick = () => {}) {
  const input = form.emoji;
  const preview = form.querySelector('[data-emoji-preview]');
  const show = (e) => {
    preview.textContent = e || '?';
    form.querySelectorAll('.emoji-opt').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.emoji === e)));
  };
  input.addEventListener('input', () => {
    show(L.cleanEmoji(input.value));
    onPick();
  });
  input.addEventListener('change', () => (input.value = L.cleanEmoji(input.value)));
  form.querySelector('.emoji-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-emoji]');
    if (!b) return;
    input.value = b.dataset.emoji;
    show(b.dataset.emoji);
    onPick();
  });
  form.querySelectorAll('input[name="color"]').forEach((r) => r.addEventListener('change', () => (preview.dataset.color = r.value)));
  return {
    set(emoji, color) {
      input.value = emoji;
      show(emoji);
      preview.dataset.color = color;
      const radio = form.querySelector(`input[name="color"][value="${color}"]`);
      if (radio) radio.checked = true;
    },
  };
}

// ---------- Payday (period start day) ----------

export function dayGrid(name, value) {
  let html = `<div class="day-grid" role="radiogroup" aria-label="Day of the month">`;
  for (let d = 1; d <= 31; d++) {
    html += `<input type="radio" id="${name}-${d}" name="${name}" value="${d}"${d === value ? ' checked' : ''}><label for="${name}-${d}">${d}</label>`;
  }
  return html + '</div>';
}

export function startDayPreview(d) {
  if (!Number.isInteger(d) || d < 1 || d > 31) return 'Use a day from 1 to 31.';
  const label = L.periodLabel(L.periodOf(L.todayISO(), d), d);
  if (d === 1) return `Periods are calendar months. This period: ${label}.`;
  return `This period: ${label}.${d > 28 ? ' In shorter months the period starts on the last day.' : ''}`;
}

// ---------- Saving rule ----------

const RULE_TEXT = {
  '50/30/20': 'Needs 50%, wants 30%, saving 20%',
  '70/20/10': 'Needs 70%, wants 10%, saving 20%',
  '80/20': 'Needs and wants 80%, saving 20%',
  Custom: 'Set your own percentages',
};

export const ruleSummary = (rule) => {
  const name = L.ruleName(rule);
  if (name !== 'Custom') return `${name}: ${RULE_TEXT[name].toLowerCase()}`;
  return rule.combined
    ? `Custom: needs and wants ${rule.need + rule.want}%, saving ${rule.saving}%`
    : `Custom: needs ${rule.need}%, wants ${rule.want}%, saving ${rule.saving}%`;
};

export function rulePicker(rule) {
  const current = L.ruleName(rule);
  const opts = [...L.RULE_PRESETS.map((p) => p.name), 'Custom'];
  const pct = (key, label) =>
    `<label class="pct"><span>${label}</span><span class="pct-box"><input name="rule-${key}" inputmode="numeric" maxlength="3" value="${rule[key]}">%</span></label>`;
  return `<div class="rule-picker">
    <div class="rule-presets" role="radiogroup" aria-label="Saving rule">${opts
      .map(
        (n) => `<label class="rule-opt"><input type="radio" name="rulePreset" value="${n}"${n === current ? ' checked' : ''}><span class="radio-dot" aria-hidden="true"></span>
        <span class="rule-name">${n}</span><span class="rule-desc">${RULE_TEXT[n]}</span></label>`,
      )
      .join('')}</div>
    <div class="rule-fields">
      <div class="pct-row">${pct('need', 'Needs')}${pct('want', 'Wants')}${pct('saving', 'Saving')}</div>
      <label class="check"><input type="checkbox" name="rule-combined"${rule.combined ? ' checked' : ''}> Show needs and wants as one amount</label>
      <span class="err" data-err="rule" role="alert"></span>
    </div>
  </div>`;
}

export function readRule(form) {
  const num = (k) => {
    const s = form[`rule-${k}`].value.trim();
    return s === '' ? NaN : Number(s);
  };
  return { need: num('need'), want: num('want'), saving: num('saving'), combined: form['rule-combined'].checked };
}

// Picking a preset fills the numbers; editing the numbers selects the matching preset or Custom.
export function wireRulePicker(form) {
  const err = form.querySelector('[data-err="rule"]');
  const fill = (p) => {
    for (const k of ['need', 'want', 'saving']) form[`rule-${k}`].value = p[k];
    form['rule-combined'].checked = p.combined;
  };
  const sync = () => {
    const rule = readRule(form);
    const name = L.checkRule(rule) ? 'Custom' : L.ruleName(rule);
    form.querySelector(`input[name="rulePreset"][value="${name}"]`).checked = true;
    err.textContent = '';
  };
  form.querySelectorAll('input[name="rulePreset"]').forEach((r) =>
    r.addEventListener('change', () => {
      const preset = L.RULE_PRESETS.find((p) => p.name === r.value);
      if (preset) fill(preset);
      else form['rule-need'].focus();
      err.textContent = '';
    }),
  );
  form.querySelectorAll('.rule-fields input').forEach((i) => i.addEventListener('input', sync));
}
