// Insights (#charts): spending by category and income vs expenses over six periods.
import * as L from '../../logic.js';
import { $, esc, money, emojiDot, dayMonth, periodName } from '../dom.js';
import { budget, viewPeriod } from '../store.js';

function niceScale(maxCents) {
  const maxR = Math.max(maxCents / 100, 1);
  const raw = maxR / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw);
  return { step: step * 100, max: step * 4 * 100 };
}

function axisLabel(cents, compact) {
  const r = cents / 100;
  if (!compact) return 'R' + r.toLocaleString('en-ZA', { maximumFractionDigits: 0 });
  if (r >= 1e6) return `R${+(r / 1e6).toFixed(1)}m`;
  return `R${+(r / 1e3).toFixed(1)}k`;
}

// Axis label under a column: "Dec" for a plain calendar month, "25 Dec" (period start) otherwise.
function shortPeriod(b, key) {
  return L.budgetIsCalendarPeriod(b, key) ? L.monthLabel(key, { month: 'short' }) : dayMonth(L.budgetPeriodRange(b, key).start);
}

function columnChartSVG(b, hist, width) {
  const h = 220;
  const padL = 48, padR = 4, padT = 10, padB = 26;
  const plotW = width - padL - padR;
  const plotH = h - padT - padB;
  const { step, max } = niceScale(Math.max(...hist.flatMap((m) => [m.income, m.expense])));
  const compact = max >= 1000000; // R10 000+
  const y = (v) => padT + plotH * (1 - v / max);
  const band = plotW / hist.length;
  const barW = Math.max(4, Math.min(24, (band - 14) / 2));
  const base = padT + plotH;

  const col = (x, v, cls) => {
    if (v <= 0) return '';
    const top = y(v);
    const hgt = base - top;
    const r = Math.min(4, barW / 2, hgt);
    return `<path class="${cls}" d="M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + barW - r}Q${x + barW},${top} ${x + barW},${top + r}V${base}Z"/>`;
  };

  let grid = '';
  for (let v = 0; v <= max; v += step) {
    grid += `<line class="${v === 0 ? 'baseline' : 'gridline'}" x1="${padL}" x2="${width - padR}" y1="${y(v)}" y2="${y(v)}"/>`;
    grid += `<text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${axisLabel(v, compact)}</text>`;
  }

  let hits = '';
  let bars = '';
  let labels = '';
  hist.forEach((m, i) => {
    const gx = padL + i * band + (band - (barW * 2 + 2)) / 2;
    const full = periodName(b, m.key);
    hits += `<rect class="hit" x="${gx - 4}" y="${padT}" width="${barW + 5}" height="${plotH}" rx="4" data-tip="${esc(`${full} · Income ${money(m.income)}`)}"/>`;
    hits += `<rect class="hit" x="${gx + barW + 1}" y="${padT}" width="${barW + 5}" height="${plotH}" rx="4" data-tip="${esc(`${full} · Expenses ${money(m.expense)}`)}"/>`;
    bars += col(gx, m.income, 's1') + col(gx + barW + 2, m.expense, 's2');
    labels += `<text x="${gx + barW + 1}" y="${h - 8}" text-anchor="middle">${esc(shortPeriod(b, m.key))}</text>`;
  });

  return `<svg viewBox="0 0 ${width} ${h}" height="${h}" role="img" aria-label="Income and expenses for the last six periods">${grid}${hits}${bars}${labels}</svg>`;
}

export function renderInsights(view) {
  const b = budget();
  const calendar = b.settings.startDay === 1;
  const sum = L.periodSummary(b, viewPeriod);
  const spend = sum.byCategory.filter((r) => r.spent > 0).sort((a, c) => c.spent - a.spent);
  const maxSpend = spend[0]?.spent || 1;
  const hist = L.history(b, viewPeriod, 6);
  const hasHist = hist.some((m) => m.income || m.expense);
  const label = periodName(b, viewPeriod);

  const spendChart = spend.length
    ? `<div class="hbars">${spend
        .map((r) => {
          const share = Math.round((r.spent / sum.expense) * 100);
          return `<div class="hbar" data-tip="${esc(`${r.category.name} · ${money(r.spent)} · ${share}% of spending`)}">
            <span class="hbar-label">${emojiDot(r.category, 'sm')}${esc(r.category.name)}</span>
            <span class="hbar-track"><span class="hbar-fill" style="width:calc((100% - 7.5rem) * ${r.spent / maxSpend})"></span><span class="hbar-val">${money(r.spent)}</span></span>
          </div>`;
        })
        .join('')}</div>
      <details class="table-view"><summary>Show as table</summary><table>
        <thead><tr><th>Category</th><th class="num">Spent</th><th class="num">Share</th></tr></thead>
        <tbody>${spend.map((r) => `<tr><td>${esc(r.category.name)}</td><td class="num">${money(r.spent)}</td><td class="num">${Math.round((r.spent / sum.expense) * 100)}%</td></tr>`).join('')}</tbody>
      </table></details>`
    : `<p class="empty">No spending in this period yet.</p>`;

  const histChart = hasHist
    ? `<div class="legend"><span><i style="background:var(--series-1)"></i>Income</span><span><i style="background:var(--series-2)"></i>Expenses</span></div>
      <div class="colchart" id="colchart"></div>
      <details class="table-view"><summary>Show as table</summary><table>
        <thead><tr><th>${calendar ? 'Month' : 'Period'}</th><th class="num">Income</th><th class="num">Expenses</th></tr></thead>
        <tbody>${hist
          .map((m) => `<tr><td>${esc(L.budgetIsCalendarPeriod(b, m.key) ? L.monthLabel(m.key, { month: 'short', year: 'numeric' }) : periodName(b, m.key))}</td><td class="num">${money(m.income)}</td><td class="num">${money(m.expense)}</td></tr>`)
          .join('')}</tbody>
      </table></details>`
    : `<p class="empty">Nothing logged in the last six ${calendar ? 'months' : 'periods'} yet.</p>`;

  view.innerHTML = `
    <div class="card chart-card">
      <p class="chart-title">Spending by category</p>
      <p class="chart-sub">${esc(label)} &middot; ${money(sum.expense)} total</p>
      ${spendChart}
    </div>
    <div class="card chart-card" style="margin-top:12px">
      <p class="chart-title">Income vs expenses</p>
      <p class="chart-sub">Six ${calendar ? 'months' : 'periods'} to ${esc(label)}</p>
      ${histChart}
    </div>`;

  const holder = $('#colchart');
  if (holder) holder.innerHTML = columnChartSVG(b, hist, Math.max(260, holder.clientWidth));
}
