// Used by both pages.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const toDay = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const longDay = s => s ? toDate(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : '';
const shortDay = s => s ? toDate(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
const phoneText = p => p && p.length === 10 ? '(' + p.slice(0, 3) + ') ' + p.slice(3, 6) + '-' + p.slice(6) : p || '';
const due = (o, price) => Math.max(0, (o.tickets || 0) - (o.free || 0)) * price;
const MEALS = [['chicken', 'chicken', 'Chicken'], ['prime', 'prime rib', 'Prime rib'], ['ravioli', 'ravioli', 'Ravioli']];
const meals = o => MEALS.reduce((n, [k]) => n + (o[k] || 0), 0);
const mealText = o => MEALS.filter(([k]) => o[k]).map(([k, n]) => o[k] + ' ' + n).join(', ');
const party = o => { try { return JSON.parse(o.party || '[]'); } catch { return []; } };
const fullName = p => [p.last, p.first].filter(Boolean).join(', ');
const nextShow = o => o.theme === 'christmas' ? 'Valentine’s' : 'Christmas';
const booth = (o, last) => '“My tickets are under ' + (o.booth || 'Kimzey') + ', and my last name is ' + (last || '…') + '.”';
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { } }
};

async function api(fn, args, pass, keepalive) {
  if (!window.API_URL) throw new Error('This page is not connected yet.');
  let r;
  try {
    // Plain text and no cookies, so it never matters which Google accounts the phone is signed in to.
    const res = await fetch(window.API_URL, { method: 'POST', credentials: 'omit', keepalive: !!keepalive, body: JSON.stringify({ fn, args, pass }) });
    r = await res.json();
  } catch { throw new Error('Could not connect. Check your internet and try again.'); }
  if (!r.ok) { const e = new Error(r.error); e.code = r.code; throw e; }
  return r.data;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// Lets someone put names on some of their tickets. Dinners come out of the order itself, so the counts always agree.
// opts: {order(): the order's dinner counts, mine(): whose name the rest stay under, next: name of the next show, changed()}
function names(box, list, opts) {
  const left = k => (opts.order()[k] || 0) - list.reduce((n, p) => n + (p[k] || 0), 0);
  const F = (i, k, label, val, more) => '<label>' + label + '<input data-i="' + i + '" data-f="' + k + '" id="p' + i + k + '" value="' + esc(val) + '" ' + (more || '') + '></label>';
  const count = p => plural(meals(p), 'ticket') + (p.last ? ' under ' + p.last : '');
  const rest = () => {
    const o = {}; MEALS.forEach(([k]) => o[k] = left(k));
    const over = MEALS.filter(([k]) => o[k] < 0);
    return over.length ? '<p class="err">The names below have ' + over.map(([k, n]) => -o[k] + ' more ' + n).join(' and ') + ' than you ordered.</p>'
      : '<p><b>Staying under ' + esc(opts.mine() || 'your name') + ': ' + plural(meals(o), 'ticket') + '</b>' + (meals(o) ? '<br>' + mealText(o) : '') + '</p>';
  };
  const draw = () => {
    box.innerHTML = '<div class="rest" aria-live="polite">' + rest() + '</div>' + list.map((p, i) => '<fieldset class="nm"><legend>' + esc(count(p)) + '</legend><div class="two">' + F(i, 'last', 'Last name', p.last, 'maxlength="40"') + F(i, 'first', 'First name <small>Optional</small>', p.first, 'maxlength="40"') + '</div>' +
      MEALS.filter(([k]) => p[k] || opts.order()[k]).map(([k, n, N]) => '<div class="row"><span>' + N + '</span><div class="step"><button type="button" data-i="' + i + '" data-k="' + k + '" data-d="-1" aria-label="One less ' + n + '"' + (p[k] ? '' : ' disabled') + '>&minus;</button><output>' + (p[k] || 0) + '</output><button type="button" data-i="' + i + '" data-k="' + k + '" data-d="1" aria-label="One more ' + n + '"' + (left(k) > 0 ? '' : ' disabled') + '>+</button></div></div>').join('') +
      F(i, 'phone', 'Do you want to add their phone number? <small>They’ll get reminder texts about this show, and hear from Nicole when she gets tickets to the ' + opts.next + ' show. Optional.</small>', p.phone, 'type="tel" inputmode="tel" maxlength="20"') +
      '<button type="button" class="plain" data-drop="' + i + '">Remove this name</button></fieldset>').join('') + (MEALS.some(([k]) => left(k) > 0) ? '<button type="button" data-more="1">' + (list.length ? 'Add another name' : 'Add a name') + '</button>' : '');
  };
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const { i, k, d } = b.dataset; let focus = '';
    if (k) { list[i][k] = (list[i][k] || 0) + Number(d); focus = '[data-i="' + i + '"][data-k="' + k + '"][data-d="' + d + '"]'; }
    if (b.dataset.drop) list.splice(b.dataset.drop, 1);
    if (b.dataset.more) { list.push({ last: '', first: '', phone: '' }); focus = '#p' + (list.length - 1) + 'last'; }
    draw(); const f = focus && box.querySelector(focus); if (f) f.focus(); if (opts.changed) opts.changed();
  };
  box.oninput = e => { const { i, f } = e.target.dataset; if (f) { list[i][f] = e.target.value; e.target.closest('fieldset').firstChild.textContent = count(list[i]); } };
  draw();
  return { draw, rest: () => { const r = box.querySelector('.rest'); if (r) r.innerHTML = rest(); },
    problem() {
      const p = list.find(x => !x.last.trim() || !meals(x) || (x.phone.trim() && x.phone.replace(/\D/g, '').length < 10));
      if (MEALS.some(([k]) => left(k) < 0)) return 'The names you added have more dinners than you ordered.';
      return !p ? '' : !p.last.trim() ? 'Add a last name for each person you added.' : !meals(p) ? 'Pick dinners for ' + p.last + '.' : 'Check the phone number for ' + p.last + '.';
    } };
}

// A pop-up month calendar. opts: {can(day), marked, chosen(day), pick(day)}
function calendar(box, start, opts) {
  let at = toDate(start || toDay(new Date())); at.setDate(1);
  const draw = () => {
    const y = at.getFullYear(), m = at.getMonth(), days = new Date(y, m + 1, 0).getDate();
    let h = '<header><button type="button" data-go="-1" aria-label="Earlier month">&#8249;</button><b>' + at.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) +
      '</b><button type="button" data-go="1" aria-label="Later month">&#8250;</button></header><div class="grid">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => '<span>' + d + '</span>').join('') + '<span></span>'.repeat(at.getDay());
    for (let d = 1; d <= days; d++) {
      const day = toDay(new Date(y, m, d));
      h += '<button type="button" data-day="' + day + '"' + (opts.can(day) ? '' : ' disabled') + (day === opts.marked ? ' class="key"' : '') + ' aria-pressed="' + !!opts.chosen(day) + '" aria-label="' + longDay(day) + '">' + d + '</button>';
    }
    box.innerHTML = h + '</div>';
  };
  box.className = 'cal';
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) { at.setMonth(at.getMonth() + Number(b.dataset.go)); draw(); }
    if (b.dataset.day) { opts.pick(b.dataset.day); draw(); }
  };
  draw();
}

const showName = o => o ? (o.theme === 'christmas' ? o.titleChristmas : o.titleValentine) : '';
// Hearts scattered at the edges for Valentine's, a string of lights for Christmas.
function dress(theme, box) {
  if (document.documentElement.dataset.look === theme) return;
  document.documentElement.dataset.look = theme;
  if (theme === 'christmas') {
    const colors = ['#c22a35', '#e9b93c', '#2f7a4d', '#3a78b8'];
    let h = '<path d="', b = '';
    for (let i = 0; i < 12; i++) h += (i ? '' : 'M0 6') + 'Q' + (i * 200 + 100) + ' 46 ' + (i + 1) * 200 + ' 6';
    for (let i = 0; i < 48; i++) {
      const t = (i % 4 + .5) / 4, x = i * 50 + 25, y = 6 + 80 * t * (1 - t), c = colors[i % 4];
      b += '<g transform="translate(' + x + ' ' + y + ')"><rect x="-4" y="-1" width="8" height="8" rx="1" fill="#2e1f25"/><path d="M-6 7h12c4 9-1 17-6 21-5-4-10-12-6-21z" fill="' + c + '"/><path d="M-3 10c-2 4-1 8 1 11" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/></g>';
    }
    box.innerHTML = '<svg width="2400" height="62" viewBox="0 0 2400 62" style="margin-left:calc(50vw - 1200px)">' + h + '" fill="none" stroke="#2e1f25" stroke-width="3"/>' + b + '</svg>';
  } else {
    const hearts = [['left:-14px;top:8px', 62, -18, '#d43f86'], ['left:26px;top:-8px', 30, 14, '#f3a6c4'], ['right:-12px;top:14px', 54, 16, '#c21f4a'], ['right:36px;top:-6px', 26, -12, '#f3a6c4'],
      ['left:8px;bottom:14px', 36, 12, '#c21f4a'], ['left:-10px;bottom:62px', 26, -8, '#f3a6c4'], ['right:6px;bottom:10px', 42, -14, '#d43f86'], ['right:-8px;bottom:66px', 24, 18, '#f3a6c4']];
    box.innerHTML = hearts.map(([at, w, turn, c]) => '<svg viewBox="0 0 32 30" width="' + w + '" style="' + at + ';transform:rotate(' + turn + 'deg)"><path fill="' + c + '" d="M16 29C6 21 1 15 1 9a8 8 0 0 1 15-4 8 8 0 0 1 15 4c0 6-5 12-15 20z"/><path d="M6 9a4 4 0 0 1 4-4" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="2" stroke-linecap="round"/></svg>').join('');
  }
}
