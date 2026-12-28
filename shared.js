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
