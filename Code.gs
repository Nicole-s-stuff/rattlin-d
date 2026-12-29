/**
 * Rattlin' D group tickets: the private half of the app.
 * Paste this whole file into script.google.com, then Deploy > New deployment > Web app,
 * "Execute as: Me", "Who has access: Anyone".
 * It makes its own private Google Sheet called "Rattlin' D Tickets" to keep everything in.
 *
 * Forgot the admin passcode? Pick resetPasscode in the menu at the top, press Run,
 * then open the admin page and choose a new one. No orders are lost.
 */
// First in the file, so it is already chosen in the menu at the top. Press Run to let Google send emails, and to get a test.
function testEmail() {
  const to = props_().getProperty('EMAIL');
  if (!to) throw new Error('Add your email address under Details on the admin page first.');
  MailApp.sendEmail({ to: to, subject: "Rattlin' D: test", body: 'It works! You will get an email like this each time someone answers.', name: "Rattlin' D Tickets" });
}

const TABS = {
  Outings: ['id', 'theme', 'titleValentine', 'titleChristmas', 'status', 'date', 'dinner', 'show', 'end', 'price', 'nights', 'deadline', 'note', 'place', 'address', 'venmo', 'booth', 'tab'],
  People: ['id', 'last', 'first', 'phone', 'mason'],
  Texts: ['id', 'outing', 'kind', 'who', 'at']
};
// Every show has its own tab of orders. The first columns are for reading; the rest are hidden and belong to the app.
const ORDER = { last: 'Last name', first: 'First name', phone: 'Phone', going: 'Going', date: 'Night', tickets: 'Tickets', chicken: 'Chicken', prime: 'Prime rib', ravioli: 'Ravioli', free: 'Free', paid: 'Paid',
  names: 'Names on the tickets', note: 'Their note', adminNote: 'My note', id: 'id', token: 'token', outing: 'outing', created: 'created', updated: 'updated', venmoTap: 'venmoTap', person: 'person', source: 'source', party: 'party' };
const ORDER_SHOWN = 14;
const cols_ = tab => tab === 'Orders' ? Object.keys(ORDER) : TABS[tab];
const MEALS = ['chicken', 'prime', 'ravioli'];
const NUMBERS = ['price', 'tickets', 'free', 'paid'].concat(MEALS);
const total_ = o => MEALS.reduce((n, k) => n + (o[k] || 0), 0);

function resetPasscode() { props_().deleteProperty('PASS'); }

function doGet() {
  return ContentService.createTextOutput("Rattlin' D tickets is running. Copy this page's link and give it to Claude.");
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    // Looking things up never waits in line. Only saving does.
    const looking = ['guest', 'names', 'past', 'hasPasscode'].indexOf(q.fn) >= 0 && props_().getProperty('SPLIT');
    if (looking) { TIDY = true; out = { ok: true, data: route_(q) }; }
    else {
      const lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try { splitOrders_(); out = { ok: true, data: route_(q) }; SpreadsheetApp.flush(); }
      finally { lock.releaseLock(); }
      tell_();
    }
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err), code: err && err.code || '' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route_(q) {
  const a = q.args || {};
  if (q.fn === 'guest') return guest_(a.token);
  if (q.fn === 'submit') return submit_(a);
  if (q.fn === 'names') return names_(a);
  if (q.fn === 'past') return past_(a).map(p => { const r = { last: p.last, first: p.first, has: !!p.phone }; MEALS.forEach(k => r[k] = p[k] || 0); return r; });
  if (q.fn === 'venmoTap') return venmoTap_(a.token);
  if (q.fn === 'hasPasscode') return !!props_().getProperty('PASS');
  if (q.fn === 'setPasscode') return setPasscode_(a.pass);
  checkPass_(q.pass);
  const admin = { load: () => 0, saveOuting: saveOuting_, saveOrder: saveOrder_, deleteOrder: x => remove_('Orders', x.id),
    saveEmail: x => props_().setProperty('EMAIL', email_(x.email)), savePerson: savePerson_, deletePerson: x => remove_('People', x.id), importOld: importOld_, texted: texted_ };
  if (!Object.prototype.hasOwnProperty.call(admin, q.fn)) fail_('Unknown request');
  admin[q.fn](a);
  return { outings: read_('Outings'), people: read_('People'), orders: read_('Orders'), texts: read_('Texts'), email: props_().getProperty('EMAIL') || '', sheet: book_().getUrl() };
}

/* ---------- guests ---------- */

function guest_(token) {
  const order = token ? read_('Orders').find(o => o.token === token) : null;
  const outings = read_('Outings');
  const open = outings.find(o => o.status === 'open');
  // A returning guest sees their own order until a new show opens.
  if (order && (!open || open.id === order.outing)) return { outing: outings.find(o => o.id === order.outing) || null, order: forGuest_(order), v: 5 };
  return { v: 5, outing: open || null, order: null, me: order ? { last: order.last, first: order.first, phone: order.phone } : null };
}

function forGuest_(o) {
  const r = {};
  ['token', 'last', 'first', 'phone', 'going', 'date', 'tickets', 'free', 'paid', 'venmoTap', 'note', 'party'].concat(MEALS).forEach(k => r[k] = o[k]);
  return r;
}

function submit_(a) {
  const orders = read_('Orders');
  const old = a.token ? orders.find(o => o.token === a.token) : null;
  if (a.token && !old) fail_('That order was removed. Reload the page to start a new one.');
  const outing = read_('Outings').find(o => old ? o.id === old.outing : o.status === 'open');
  if (!outing || outing.status !== 'open') fail_('Orders are closed for this show.');
  if (!old && orders.filter(o => o.outing === outing.id).length > 800) fail_('This form is full.');
  const o = { last: text_(a.last, 40), first: text_(a.first, 40), phone: phone_(a.phone), note: text_(a.note, 400), going: a.going === 'yes' ? 'yes' : 'no' };
  if (!o.last) fail_('Please add your last name.');
  if (o.going === 'yes') {
    o.tickets = count_(a.tickets); MEALS.forEach(k => o[k] = count_(a[k]));
    if (o.tickets < 1) fail_('Please choose how many tickets you want.');
    if (total_(o) !== o.tickets) fail_('The number of dinners needs to match the number of tickets.');
    o.date = day_(a.date);
    const nights = String(outing.nights || '').split(',').filter(String);
    const keeps = old && old.date === o.date;
    if (!o.date || (!keeps && o.date !== outing.date && nights.length && nights.indexOf(o.date) < 0)) fail_('Please pick one of the show nights.');
    // Someone from an earlier show keeps the phone number already on file.
    const before = (a.party || []).some(p => p.has) ? past_(a) : [];
    const was = old && old.party ? JSON.parse(old.party) : [];
    (a.party || []).forEach(p => { if (p.has && !p.phone) p.phone = (before.concat(was).find(x => key_(x) === key_(p)) || {}).phone || ''; });
    o.party = party_(a.party, o);
    apart_(o, old, orders.filter(x => x.outing === outing.id));
  } else { o.tickets = 0; MEALS.forEach(k => o[k] = 0); o.date = o.party = ''; }
  const now = new Date().toISOString();
  o.updated = now;
  if (old) {
    const was = brief_(old);
    Object.assign(old, o);
    if (old.adminNote === OFF || old.adminNote === OFF_ASK) old.adminNote = '';
    if (a.off && o.going === 'no') takeOff_(old);
    write_('Orders', old); keepParty_(o.party);
    if (brief_(old) !== was) news_(old, outing, true);
    return forGuest_(old);
  }
  const row = Object.assign({ id: id_(), token: Utilities.getUuid().replace(/-/g, ''), outing: outing.id, created: now, free: 0, paid: 0, source: 'form' }, o);
  row.person = match_(row);
  if (a.off && row.going === 'no') { takeOff_(row); write_('Orders', row); news_(row, outing); return forGuest_(row); }
  const who = row.person && read_('People').find(p => p.id === row.person);
  if (who && (!who.phone || !who.first)) { who.phone = who.phone || row.phone; who.first = who.first || row.first; write_('People', who); }
  write_('Orders', row);
  keepParty_(row.party);
  news_(row, outing);
  return forGuest_(row);
}

const OFF = 'Asked not to hear about future shows. Taken off your list.';
const OFF_ASK = 'Asked not to hear about future shows, but the app could not tell who they are on your list. Remove them under My list.';

/** They asked not to hear about future shows: remove them from the list. The answer itself stays, so Nicole can see who it was. */
function takeOff_(o) {
  const id = o.person || match_(o);
  if (id && read_('People').some(p => p.id === id)) { remove_('People', id); o.adminNote = OFF; }
  else o.adminNote = read_('People').some(p => plain_(p.last) === plain_(o.last)) ? OFF_ASK : OFF;
  o.person = '';
}

/* Email to Nicole. It's written while the order is saved, but sent afterward, so it can never hold up or lose an order. */
let NEWS = null;
const brief_ = o => JSON.stringify([o.last, o.first, o.phone, o.going, o.date, o.note, o.party, o.adminNote].concat(MEALS.map(k => o[k])));
function news_(o, outing, changed) {
  const who = [o.first, o.last].filter(String).join(' '), s = n => n === 1 ? '' : 's', food = p => MEALS.filter(k => p[k]).map(k => p[k] + ' ' + ORDER[k].toLowerCase()).join(', ');
  const night = d => Utilities.formatDate(new Date(d + 'T12:00:00Z'), 'UTC', 'EEEE, MMMM d'), phone = o.phone ? 'Phone: (' + o.phone.slice(0, 3) + ') ' + o.phone.slice(3, 6) + '-' + o.phone.slice(6) : '';
  const lines = [], yes = o.going === 'yes', party = o.party ? JSON.parse(o.party) : [];
  if (yes) {
    const due = Math.max(0, o.tickets - o.free) * outing.price;
    lines.push(who + (changed ? ' changed their order.' : ' is coming!'), '', o.tickets + ' ticket' + s(o.tickets) + ': ' + food(o), night(o.date) + (o.date === outing.date ? '' : ' (a different night)'), 'Total $' + due + (o.paid ? ', paid $' + o.paid : ''));
    if (party.length) lines.push('', 'Names on the tickets:', ...party.map(p => '- ' + [p.last, p.first].filter(String).join(', ') + ': ' + food(p)));
  } else lines.push(who + ' is not coming this time.' + (o.adminNote === OFF ? ' They asked to come off your list for future shows, so they were removed.' : o.adminNote === OFF_ASK ? ' ' + OFF_ASK : ''));
  if (phone) lines.push('', phone);
  if (o.note) lines.push('', 'Their note: ' + o.note);
  const all = read_('Orders').filter(x => x.outing === outing.id && x.going === 'yes'), sum = k => all.reduce((n, x) => n + x[k], 0);
  lines.push('', 'So far: ' + sum('tickets') + ' ticket' + s(sum('tickets')) + ' (' + MEALS.map(k => sum(k) + ' ' + ORDER[k].toLowerCase()).join(', ') + ')', '', 'See everyone: https://nicole-s-stuff.github.io/rattlin-d/admin.html');
  NEWS = { subject: "Rattlin' D: " + who + (yes ? (changed ? ' changed to ' : ', ') + o.tickets + ' ticket' + s(o.tickets) : ' is not coming'), body: lines.join('\n') };
}
function tell_() {
  const to = NEWS && props_().getProperty('EMAIL');
  if (!to) return;
  try { MailApp.sendEmail({ to: to, subject: NEWS.subject, body: NEWS.body, name: "Rattlin' D Tickets" }); } catch (e) { console.error('Email not sent: ' + e); }
}

/** Checks the names someone added for the rest of their tickets. Each name takes some of the order's dinners. */
function party_(list, o) {
  if (!Array.isArray(list) || !list.length) return '';
  const used = {};
  const clean = list.slice(0, 40).map(p => {
    const r = { last: text_(p.last, 40), first: text_(p.first, 40), phone: phone_(p.phone) };
    MEALS.forEach(k => { r[k] = count_(p[k]); used[k] = (used[k] || 0) + r[k]; });
    if (!r.last) fail_('Add a last name for each person you added.');
    if (!total_(r)) fail_('Pick dinners for ' + r.last + '.');
    if (r.phone && r.phone.length < 10) fail_('Check the phone number for ' + r.last + '.');
    return r;
  });
  MEALS.forEach(k => { if (used[k] > o[k]) fail_('The names you added have more dinners than you ordered.'); });
  return JSON.stringify(clean);
}

/** People added with a phone number join the list, so they hear about the next show too. */
function keepParty_(party) {
  if (!party) return;
  const off = read_('Orders').filter(o => o.adminNote === OFF && o.phone).map(o => o.phone);
  JSON.parse(party).forEach(p => {
    if (!p.phone || off.indexOf(p.phone) >= 0) return;
    const id = match_(p), known = id && read_('People').find(x => x.id === id);
    if (known) { if (!known.phone) { known.phone = p.phone; write_('People', known); } return; }
    write_('People', { id: id_(), last: p.last, first: p.first, phone: p.phone });
  });
}

function venmoTap_(token) {
  const o = token && read_('Orders').find(x => x.token === token);
  if (o) { o.venmoTap = new Date().toISOString(); write_('Orders', o); }
  return true;
}

/** Tie an order to someone on the contact list: same phone, or the only person with that last name. */
function match_(o) {
  const people = read_('People');
  const byPhone = o.phone && people.find(p => p.phone === o.phone);
  if (byPhone) return byPhone.id;
  const taken = o.outing ? read_('Orders').filter(x => x.outing === o.outing && x.id !== o.id).map(x => x.person) : [];
  const same = people.filter(p => plain_(p.last) === plain_(o.last) && taken.indexOf(p.id) < 0 && maybeFirst_(o.first, p.first));
  return same.length === 1 ? same[0].id : '';
}

const plain_ = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const on_ = o => o.going === 'yes' ? [o].concat(o.party ? JSON.parse(o.party) : []) : [];

/** Splits "Janet & Nate" into janet, nate so either one is recognized. */
const firsts_ = s => String(s || '').toLowerCase().split(/[^a-z]+/).filter(x => x && x !== 'and');
const sameFirst_ = (a, b) => { const x = firsts_(a), y = firsts_(b); return x.some(p => y.some(q => p.indexOf(q) === 0 || q.indexOf(p) === 0)); };
const maybeFirst_ = (a, b) => !firsts_(a).length || !firsts_(b).length || sameFirst_(a, b);
const key_ = p => plain_(p.last) + '|' + plain_(p.first);

/** Names on the list for the drop-down. The page asks for them once, so they show the moment someone types. Never phone numbers. */
function names_(a) {
  const start = a.all ? '' : plain_(a.start).slice(0, 2);
  if (!a.all && start.length < 2) return [];
  const all = read_('Orders'), own = a.token && all.find(o => o.token === a.token);
  const open = read_('Outings').find(o => own ? o.id === own.outing : o.status === 'open');
  const hit = p => plain_(p.last).indexOf(start) === 0, taken = {}, mine = {};
  if (own) on_(own).forEach(p => mine[plain_(p.last)] = 1);
  all.filter(o => open && o.outing === open.id && o !== own).forEach(o => on_(o).filter(hit).forEach(p => taken[plain_(p.last)] = p.last));
  const out = read_('People').filter(hit).map(p => ({ last: p.last, first: p.first, need: taken[plain_(p.last)] && !mine[plain_(p.last)] ? 'taken' : '' }));
  Object.keys(taken).forEach(k => { if (!mine[k] && !out.some(p => plain_(p.last) === k)) out.push({ last: taken[k], first: '', need: 'taken', hide: true }); });
  return out.sort((x, y) => key_(x) < key_(y) ? -1 : 1);
}

/**
 * People this buyer ordered for at earlier shows. Needs their last name AND phone number, so nobody can look up someone else's group.
 * Leaves out anyone who has since ordered for themselves, or is already on an order for this show.
 */
function past_(a) {
  const phone = phone_(a.phone), last = plain_(a.last);
  if (phone.length < 10 || !last) return [];
  const orders = read_('Orders'), own = a.token && orders.find(o => o.token === a.token);
  const open = read_('Outings').find(o => own ? o.id === own.outing : o.status === 'open');
  if (!open) return [];
  const yes = orders.filter(o => o.going === 'yes'), now = yes.filter(o => o.outing === open.id && o !== own);
  const same = (x, p) => (x.phone && x.phone === p.phone) || (plain_(x.last) === plain_(p.last) && (key_(x) === key_(p) || sameFirst_(x.first, p.first)));
  const found = {};
  yes.filter(o => o.outing !== open.id && o.phone === phone && plain_(o.last) === last && o.party)
    .sort((x, y) => x.date < y.date ? 1 : -1)
    .forEach(o => JSON.parse(o.party).forEach(p => {
      const k = key_(p);
      if (found[k]) { if (!found[k].phone) found[k].phone = p.phone; return; }
      if (yes.some(x => x.created > o.created && x.phone !== phone && same(x, p)) || now.some(x => on_(x).some(y => same(y, p)))) return;
      found[k] = p;
    }));
  return Object.keys(found).map(k => found[k]);
}

/** Two sets of tickets can't sit at the booth under the very same name. */
function apart_(o, old, orders) {
  const key = key_, used = {}, mine = old ? on_(Object.assign({}, old)).map(key) : [];
  orders.filter(x => !old || x.id !== old.id).forEach(x => on_(x).forEach(p => used[key(p)] = 1));
  on_(o).forEach(p => {
    const k = key(p);
    if (used[k] && mine.indexOf(k) < 0) fail_('There are already tickets under ' + [p.last, p.first].filter(String).join(', ') + (p.first ? '. If this is a different order, change the first name so we can keep them separate.' : '. Please add a first name or initial so we can keep them separate.'), 'first');
    used[k] = 1;
  });
}

/* ---------- admin ---------- */

function setPasscode_(pass) {
  if (props_().getProperty('PASS')) fail_('A passcode is already set.', 'pass');
  if (String(pass || '').length < 6) fail_('Use at least 6 characters.');
  const salt = Utilities.getUuid();
  props_().setProperty('PASS', salt + ':' + hash_(salt + pass));
  book_();
  return true;
}

function checkPass_(pass) {
  const saved = props_().getProperty('PASS');
  if (!saved) fail_('Choose a passcode first.', 'pass');
  const cache = CacheService.getScriptCache(), misses = Number(cache.get('misses') || 0);
  if (misses >= 15) fail_('Too many wrong tries. Wait 10 minutes.', 'wait');
  const at = saved.indexOf(':');
  if (hash_(saved.slice(0, at) + pass) !== saved.slice(at + 1)) {
    cache.put('misses', String(misses + 1), 600);
    fail_('That passcode is not right.', 'pass');
  }
}

function hash_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}

function saveOuting_(a) {
  const all = read_('Outings');
  const o = all.find(x => x.id === a.id) || { id: id_() };
  if (!day_(a.date)) fail_('Pick the main date.');
  const oldDate = o.date;
  Object.assign(o, { theme: a.theme === 'christmas' ? 'christmas' : 'valentine', titleValentine: text_(a.titleValentine, 80), titleChristmas: text_(a.titleChristmas, 80), status: a.status === 'open' ? 'open' : 'closed', date: day_(a.date), dinner: time_(a.dinner), show: time_(a.show), end: time_(a.end),
    price: Math.max(0, Number(a.price) || 0), nights: String(a.nights || '').split(',').filter(day_).sort().join(','), deadline: day_(a.deadline), note: text_(a.note, 500),
    place: text_(a.place, 80), address: text_(a.address, 150), venmo: text_(a.venmo, 40).replace(/[^\w-]/g, ''), booth: text_(a.booth, 40) });
  if (o.status === 'open') all.forEach(x => { if (x.id !== o.id && x.status === 'open') { x.status = 'closed'; write_('Outings', x); } });
  write_('Outings', o);
  nameTab_(o);
  if (a.moveOrders && oldDate && oldDate !== o.date) read_('Orders').forEach(r => {
    if (r.outing === o.id && r.date === oldDate) { r.date = o.date; write_('Orders', r); }
  });
}

function saveOrder_(a) {
  let o = a.id ? read_('Orders').find(x => x.id === a.id) : null;
  if (a.id && !o) fail_('That order is no longer there.');
  const isNew = !o;
  if (isNew) o = { id: id_(), token: Utilities.getUuid().replace(/-/g, ''), outing: text_(a.outing, 40), created: new Date().toISOString(), free: 0, paid: 0, tickets: 0, chicken: 0, prime: 0, ravioli: 0, source: 'admin' };
  ['last', 'first', 'person'].forEach(k => { if (k in a) o[k] = text_(a[k], 60); });
  ['note', 'adminNote'].forEach(k => { if (k in a) o[k] = text_(a[k], 400); });
  if ('phone' in a) o.phone = phone_(a.phone);
  if ('going' in a) o.going = a.going === 'yes' ? 'yes' : 'no';
  if ('date' in a) o.date = day_(a.date);
  MEALS.concat('free').forEach(k => { if (k in a) o[k] = count_(a[k]); });
  if (o.going === 'no') { MEALS.concat('free').forEach(k => o[k] = 0); o.date = o.party = ''; }
  o.tickets = total_(o);
  if ('party' in a && o.going === 'yes') o.party = party_(a.party, o);
  o.free = Math.min(o.free, o.tickets);
  if ('paid' in a) o.paid = Math.max(0, Math.round((Number(a.paid) || 0) * 100) / 100);
  if (!o.last && !o.first) fail_('Add a name.');
  if (o.person === 'new') { o.person = id_(); write_('People', { id: o.person, last: o.last, first: o.first, phone: o.phone }); }
  else if (isNew && !o.person) o.person = match_(o);
  o.updated = new Date().toISOString();
  write_('Orders', o);
  if ('party' in a) keepParty_(o.party);
}

function savePerson_(a) {
  const p = (a.id && read_('People').find(x => x.id === a.id)) || { id: id_() };
  p.last = text_(a.last, 40); p.first = text_(a.first, 40); p.phone = phone_(a.phone); p.mason = a.mason === 'yes' ? 'yes' : '';
  if (!p.last && !p.first) fail_('Add a name.');
  write_('People', p);
}

function texted_(a) {
  const id = [a.outing, a.kind, a.who].map(x => text_(x, 40)).join('-');
  write_('Texts', { id: id, outing: text_(a.outing, 40), kind: text_(a.kind, 10), who: text_(a.who, 40), at: new Date().toISOString() });
}

/** Brings in names, phone numbers and the finished orders from the old spreadsheet. */
function importOld_(a) {
  const m = String(a.link || '').match(/[-\w]{25,}/);
  if (!m) fail_('Paste the whole link to your spreadsheet.');
  if (props_().getProperty('IMPORTED') === m[0]) fail_('That spreadsheet was already brought in.');
  const old = SpreadsheetApp.openById(m[0]), sheet = old.getSheets()[0], zone = old.getSpreadsheetTimeZone();
  const rows = sheet.getDataRange().getValues();
  if (String(rows[1] && rows[1][1]).trim() !== 'Name') fail_('That sheet is not laid out like the Rattlin\' D one.');
  const have = read_('People').filter(p => p.phone);
  const outing = id_(), people = [], orders = [], tally = {};
  rows.slice(2).forEach(r => {
    const name = String(r[1]).trim();
    if (!name) return;
    const cut = name.replace(/\*/g, '').split(','), last = cut[0].trim(), first = cut.slice(1).join(',').trim();
    const digits = String(r[9] || '').replace(/\D/g, '').slice(-10);
    // A * means the Masons' group. Anyone else in it with a phone number gets their own texts instead.
    const mason = name.indexOf('*') >= 0 && (!digits || last === 'Mason') ? 'yes' : '';
    const known = digits && have.find(p => p.phone === digits), id = known ? known.id : id_();
    if (!known) people.push({ id: id, last: last, first: first, phone: digits, mason: mason });
    const chicken = count_(r[3]), prime = count_(r[4]);
    if (!(chicken + prime)) return;
    const date = oldDay_(r[0], zone), now = new Date().toISOString();
    tally[date] = (tally[date] || 0) + 1;
    orders.push({ id: id_(), token: Utilities.getUuid().replace(/-/g, ''), outing: outing, created: now, updated: now, last: last, first: first, phone: digits, going: 'yes', date: date,
      tickets: chicken + prime, chicken: chicken, prime: prime, free: count_(r[8]), paid: money_(r[6]), person: id, source: 'spreadsheet' });
  });
  const main = Object.keys(tally).sort((x, y) => tally[y] - tally[x])[0];
  if (orders.length) {
    const first = rows.slice(2).find(r => count_(r[3]) + count_(r[4]) > count_(r[8]) && money_(r[5]));
    const price = first ? money_(first[5]) / (count_(first[3]) + count_(first[4]) - count_(first[8])) : 45;
    write_('Outings', { id: outing, theme: main && main.slice(5, 7) >= '10' ? 'christmas' : 'valentine', titleValentine: 'My Funny Valentine', status: 'closed', date: main, dinner: '18:00', show: '19:00', end: '21:00', price: price, nights: '',
      place: "Rattlin' D Playhouse", address: '505 Hope Circle, Hurricane, UT 84737', venmo: 'nkimzey', booth: 'Kimzey' });
  }
  append_('People', people);
  append_('Orders', orders, outing);
  props_().setProperty('IMPORTED', m[0]);
}

function oldDay_(v, zone) {
  if (v instanceof Date) return Utilities.formatDate(v, zone, 'yyyy-MM-dd');
  const d = new Date(String(v) + ' ' + new Date().getFullYear());
  if (isNaN(d)) return '';
  if (d.getTime() > Date.now() + 60 * 864e5) d.setFullYear(d.getFullYear() - 1);
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/* ---------- the sheet ---------- */

function props_() { return PropertiesService.getScriptProperties(); }

let BOOK = null;
function book_() {
  if (BOOK) return BOOK;
  const id = props_().getProperty('SHEET');
  if (id) return BOOK = SpreadsheetApp.openById(id);
  BOOK = SpreadsheetApp.create("Rattlin' D Tickets");
  const blank = BOOK.getSheets()[0];
  Object.keys(TABS).forEach(name => heading_(BOOK.insertSheet(name), TABS[name]));
  BOOK.deleteSheet(blank);
  props_().setProperty('SHEET', BOOK.getId());
  props_().setProperty('SPLIT', '1');
  return BOOK;
}

function heading_(s, titles) {
  s.getRange(1, 1, 1, titles.length).setValues([titles]).setFontWeight('bold');
  s.setFrozenRows(1);
}

const tabName_ = o => (o.theme === 'christmas' ? 'Christmas ' : "Valentine's ") + o.date.slice(0, 4);
const freeName_ = name => { let n = name, i = 2; while (book_().getSheetByName(n)) n = name + ' (' + i++ + ')'; return n; };

/** The tab that holds one show's orders. Found by its number, so Nicole can rename or move it. */
function showTab_(outing) {
  const o = read_('Outings').find(x => x.id === outing);
  if (!o) fail_('That show is no longer there.');
  const have = o.tab && book_().getSheets().find(s => String(s.getSheetId()) === o.tab);
  if (have) return have;
  const s = book_().insertSheet(freeName_(tabName_(o)), 0), n = cols_('Orders').length;
  heading_(s, cols_('Orders').map(c => ORDER[c]));
  s.hideColumns(ORDER_SHOWN + 1, n - ORDER_SHOWN);
  o.tab = String(s.getSheetId());
  write_('Outings', o);
  return s;
}

/** Keeps the tab's name matching the show, unless Nicole gave it a name of her own. */
function nameTab_(o) {
  const s = showTab_(o.id), now = s.getName(), want = tabName_(o);
  if (/^(Christmas|Valentine's) \d{4}( \(\d+\))?$/.test(now) && now.replace(/ \(\d+\)$/, '') !== want) s.setName(freeName_(want));
}

/** Once only: moves the orders from the single old tab into a tab for each show. The old tab is hidden, not deleted. */
function splitOrders_() {
  if (!props_().getProperty('SHEET') || props_().getProperty('SPLIT')) return;
  const old = book_().getSheetByName('Orders'), was = ['id', 'token', 'outing', 'created', 'updated', 'last', 'first', 'phone', 'going', 'date', 'tickets', 'chicken', 'prime', 'ravioli', 'free', 'paid', 'venmoTap', 'note', 'adminNote', 'person', 'source', 'party'];
  heading_(book_().getSheetByName('Outings'), TABS.Outings);
  if (old) {
    const all = rows_(old, was);
    read_('Outings').slice().sort((x, y) => x.date < y.date ? -1 : 1).forEach(o => { showTab_(o.id); append_('Orders', all.filter(x => x.outing === o.id), o.id); });
    old.setName(freeName_('Old orders (backup)'));
    old.hideSheet();
  }
  props_().setProperty('SPLIT', '1');
}

// What each tab holds, kept for the length of one request.
let SEEN = {};
function values_(s) { const k = s.getSheetId(); return SEEN[k] || (SEEN[k] = s.getDataRange().getValues()); }
function changed_(s) { delete SEEN[s.getSheetId()]; }

function rows_(s, cols) {
  const at = cols.indexOf('id');
  return values_(s).slice(1).filter(r => r[at] !== '' && r[at] !== undefined).map(r => {
    const o = {};
    cols.forEach((c, i) => o[c] = NUMBERS.indexOf(c) >= 0 ? Number(r[i]) || 0 : r[i] === undefined ? '' : String(r[i]));
    return o;
  });
}

function read_(tab) {
  if (tab === 'Orders') {
    const tabs = read_('Outings').map(o => o.tab).filter(String);
    return book_().getSheets().filter(s => tabs.indexOf(String(s.getSheetId())) >= 0).reduce((all, s) => all.concat(rows_(s, cols_('Orders'))), []);
  }
  if (tab === 'People') tidyPeople_();
  return rows_(book_().getSheetByName(tab), TABS[tab]);
}

/** Nicole can type names straight into the People tab. New rows get an id, and phone numbers can be typed any way. */
let TIDY = false;
function tidyPeople_() {
  if (TIDY) return;
  TIDY = true;
  const s = book_().getSheetByName('People'), n = s.getLastRow() - 1, w = TABS.People.length;
  changed_(s);
  if (n < 1) return;
  s.getRange(2, 1, n, w).getValues().forEach((r, i) => {
    const phone = phone_(r[3]), lost = !r[0] && (String(r[1]).trim() || String(r[2]).trim());
    if (lost || String(r[3]) !== phone) s.getRange(i + 2, 1, 1, w).setValues([["'" + (r[0] || id_())].concat(String(r[1]).trim(), String(r[2]).trim(), phone, String(r[4] || '')).map((v, c) => c && v ? "'" + v : v)]);
  });
}

// Words are stored with a leading ' so the sheet never turns them into a date or a formula.
function row_(tab, o) {
  if (tab === 'Orders') o = Object.assign({}, o, { names: (o.party ? JSON.parse(o.party) : []).map(p => [p.last, p.first].filter(String).join(', ') + ': ' + total_(p) + ' (' + MEALS.filter(k => p[k]).map(k => p[k] + ' ' + ORDER[k].toLowerCase()).join(', ') + ')').join('; ') });
  return cols_(tab).map(c => NUMBERS.indexOf(c) >= 0 ? Number(o[c]) || 0 : o[c] ? "'" + o[c] : '');
}

function find_(s, tab, id) {
  const c = cols_(tab).indexOf('id');
  return values_(s).findIndex((r, i) => i > 0 && String(r[c]) === id) + 1;
}

function write_(tab, o) {
  const s = tab === 'Orders' ? showTab_(o.outing) : book_().getSheetByName(tab);
  s.getRange(find_(s, tab, o.id) || Math.max(s.getLastRow(), 1) + 1, 1, 1, cols_(tab).length).setValues([row_(tab, o)]);
  changed_(s);
}

function append_(tab, list, outing) {
  if (!list.length) return;
  const s = tab === 'Orders' ? showTab_(outing) : book_().getSheetByName(tab);
  s.getRange(s.getLastRow() + 1, 1, list.length, cols_(tab).length).setValues(list.map(o => row_(tab, o)));
  changed_(s);
}

function remove_(tab, id) {
  const tabs = tab === 'Orders' ? read_('Outings').map(o => o.tab).filter(String) : [];
  book_().getSheets().filter(s => tab === 'Orders' ? tabs.indexOf(String(s.getSheetId())) >= 0 : s.getName() === tab).forEach(s => {
    const at = find_(s, tab, id);
    if (at) { s.deleteRow(at); changed_(s); }
  });
}

/* ---------- small helpers ---------- */

function fail_(msg, code) { const e = new Error(msg); e.code = code || ''; throw e; }
function id_() { return 'x' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function text_(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function phone_(v) { return String(v || '').replace(/\D/g, '').slice(-10); }
function count_(v) { return Math.min(99, Math.max(0, Math.floor(Number(v) || 0))); }
function money_(v) { return typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, '')) || 0; }
function email_(v) { const t = text_(v, 100); if (t && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(t)) fail_('Check the email address.'); return t; }
function day_(v) { return /^\d{4}-\d\d-\d\d$/.test(v || '') ? v : ''; }
function time_(v) { return /^\d\d:\d\d$/.test(v || '') ? v : ''; }
