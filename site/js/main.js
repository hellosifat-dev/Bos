// BOS showcase: page behaviour. The 3D stage lives in scene.js and loads after the page is usable.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const money = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------- top bar colour and the active link ----------
const top = $('#top');
const sections = $$('main > section[id]');
const paperIds = new Set(['modules', 'screens', 'books', 'roles', 'install', 'demo']);
function onScroll() {
  const y = 72;
  let cur = null;
  for (const s of sections) { const r = s.getBoundingClientRect(); if (r.top <= y && r.bottom > y) { cur = s.id; break; } }
  const overFooter = $('.end').getBoundingClientRect().top <= y;
  top.classList.toggle('on-paper', !overFooter && paperIds.has(cur));
  top.classList.toggle('on-ink', overFooter || ((cur === 'story') || (cur === 'hero' || !cur) && scrollY > 40));
  const map = { story: 'story', modules: 'modules', screens: 'screens', books: 'books', roles: 'books', install: 'install', demo: 'install' };
  $$('.top-links a').forEach((a) => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + map[cur]));
  $$('.top-links a[aria-current]').forEach((a) => a.setAttribute('aria-current', 'true'));
}
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ---------- phone menu ----------
const menu = $('#menu'), menuBtn = $('#menuBtn');
function setMenu(open) {
  menuBtn.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('menu-open', open);
  if (open) { menu.hidden = false; requestAnimationFrame(() => menu.classList.add('open')); $('a', menu).focus({ preventScroll: true }); }
  else { menu.classList.remove('open'); setTimeout(() => { if (!menu.classList.contains('open')) menu.hidden = true; }, reduce ? 0 : 500); }
}
menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
$$('a', menu).forEach((a) => a.addEventListener('click', () => setMenu(false)));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') { setMenu(false); menuBtn.focus(); } });

// ---------- story steps ----------
const steps = $$('.step');
const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('active', e.isIntersecting)), { rootMargin: '-45% 0px -45% 0px' });
steps.forEach((s) => io.observe(s));

// ---------- hero tally (fed by the receipts the 3D terminal prints) ----------
let sales = 0, orders = 0;
function addSale(b) {
  orders += 1; sales += b.total;
  $('#tSales').textContent = 'BDT ' + money(sales);
  $('#tOrders').textContent = String(orders);
}

// ---------- tabs helper (roving focus, arrows) ----------
function tabs(list, onPick) {
  const items = $$('[role="tab"]', list);
  const pick = (t, focus) => {
    items.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; });
    onPick(t); if (focus) t.focus();
  };
  items.forEach((t, i) => {
    t.addEventListener('click', () => pick(t));
    t.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); pick(items[(i + d + items.length) % items.length], true); }
      if (e.key === 'Home') { e.preventDefault(); pick(items[0], true); }
      if (e.key === 'End') { e.preventDefault(); pick(items[items.length - 1], true); }
    });
  });
}

// ---------- module keys ----------
tabs($('.keys'), (t) => {
  t.classList.add('pressing'); setTimeout(() => t.classList.remove('pressing'), 120);
  $$('.mod').forEach((m) => { m.hidden = m.id !== t.getAttribute('aria-controls'); });
});

// ---------- screen ring ----------
{
  const ring = $('#ring'), panels = $$('.panel', ring), n = panels.length, step = 360 / n;
  const label = $('#ringLabel');
  let angle = 0, target = 0, dragging = false, sx = 0, sa = 0, raf = 0, moved = 0;
  const radius = () => ring.offsetWidth / 2 / Math.tan(Math.PI / n) + 40;
  function layout() { const r = radius(); panels.forEach((p, i) => { p.style.transform = `rotateY(${i * step}deg) translateZ(${r}px)`; }); }
  function render() {
    angle += (target - angle) * (reduce ? 1 : 0.14);
    ring.style.transform = `translateZ(${-radius()}px) rotateY(${angle}deg)`;
    const idx = ((Math.round(-target / step) % n) + n) % n;
    panels.forEach((p, i) => { const d = Math.abs(((i * step + angle) % 360 + 540) % 360 - 180); p.style.opacity = String(Math.max(0.25, 1 - (180 - d) / 140 * 0)); p.setAttribute('aria-hidden', String(i !== idx)); });
    const name = $('figcaption', panels[idx]).textContent;
    if (label.textContent !== name) label.textContent = name;
    if (Math.abs(target - angle) > 0.05 || dragging) raf = requestAnimationFrame(render); else raf = 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(render); };
  const snap = () => { target = Math.round(target / step) * step; kick(); };
  $('#ringPrev').addEventListener('click', () => { target += step; snap(); });
  $('#ringNext').addEventListener('click', () => { target -= step; snap(); });
  ring.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { target += step; snap(); } if (e.key === 'ArrowRight') { target -= step; snap(); } });
  ring.addEventListener('pointerdown', (e) => { dragging = true; moved = 0; sx = e.clientX; sa = target; ring.setPointerCapture(e.pointerId); ring.classList.add('dragging'); kick(); });
  ring.addEventListener('pointermove', (e) => { if (!dragging) return; moved = Math.abs(e.clientX - sx); target = sa + (e.clientX - sx) * 0.3; });
  const end = () => { if (!dragging) return; dragging = false; ring.classList.remove('dragging'); snap(); };
  ring.addEventListener('pointerup', end); ring.addEventListener('pointercancel', end);
  addEventListener('resize', () => { layout(); kick(); });
  layout(); kick();
}

// ---------- the balance scale ----------
{
  const E = {
    sale: { t: 'Sale on credit', ref: 'JE-0418', rows: [['Accounts receivable', 4200, 0], ['Cost of goods sold', 2900, 0], ['Sales revenue', 0, 4000], ['VAT payable', 0, 200], ['Inventory', 0, 2900]], note: 'A customer buys BDT 4,000 of goods plus 5% VAT on credit. The goods cost the shop BDT 2,900, so stock goes down by that much.' },
    pay: { t: 'Customer pays', ref: 'JE-0419', rows: [['Cash in hand', 4200, 0], ['Accounts receivable', 0, 4200]], note: 'The same customer settles the bill in cash. What they owed becomes cash in the till.' },
    ret: { t: 'Goods returned', ref: 'JE-0420', rows: [['Sales returns', 1000, 0], ['VAT payable', 50, 0], ['Inventory', 725, 0], ['Accounts receivable', 0, 1050], ['Cost of goods sold', 0, 725]], note: 'One item comes back. The sale and its VAT are reversed and the item goes back on the shelf at what it cost.' },
    payroll: { t: 'Payroll paid', ref: 'JE-0421', rows: [['Salaries expense', 86000, 0], ['Bank account', 0, 86000]], note: 'November salaries for five staff, after attendance and deductions, paid from the bank.' },
    exp: { t: 'Rent approved', ref: 'JE-0422', rows: [['Rent expense', 65000, 0], ['Cash in hand', 0, 65000]], note: 'A manager approves the December rent for the Gulshan branch. Only approved expenses reach the books.' },
    adj: { t: 'Stock counted in', ref: 'JE-0423', rows: [['Inventory', 1800, 0], ['Stock adjustment gain', 0, 1800]], note: 'A shelf count finds 12 more units than the system had. The difference is recorded with a reason.' },
  };
  const beam = $('#beam'), panL = $('#panL'), panR = $('#panR'), wL = $('#weightsL'), wR = $('#weightsR');
  const state = $('#scaleState'), rows = $('#jRows');
  const NS = 'http://www.w3.org/2000/svg';
  const fills = ['#dfe7ff', '#d7efe6', '#f6e3c7', '#e8ece6', '#f4d9d6'];
  let timer = 0;
  function weights(g, list, cx) {
    g.replaceChildren();
    const max = Math.max(...list.map((r) => r[1]));
    let y = 160;
    list.forEach(([name, amt], i) => {
      const h = 16 + Math.round(10 * Math.sqrt(amt / max)), w = 118;
      y -= h;
      const el = document.createElementNS(NS, 'g'); el.setAttribute('class', 'wt');
      const r = document.createElementNS(NS, 'rect');
      Object.entries({ x: cx - w / 2, y, width: w, height: h, rx: 4, fill: fills[i % fills.length] }).forEach(([k, v]) => r.setAttribute(k, v));
      const tx = document.createElementNS(NS, 'text');
      Object.entries({ x: cx, y: y + h / 2 + 4, 'text-anchor': 'middle' }).forEach(([k, v]) => tx.setAttribute(k, v));
      tx.textContent = name.length > 17 ? name.slice(0, 16) + '\u2026' : name;
      el.append(r, tx);
      if (!reduce) { el.style.transform = 'translateY(-60px)'; el.style.opacity = '0'; el.style.transition = `transform .5s cubic-bezier(.3,1.4,.5,1) ${i * 0.09}s, opacity .3s ${i * 0.09}s`; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transform = ''; el.style.opacity = '1'; })); }
      g.append(el);
    });
  }
  function tilt(deg) {
    beam.style.transform = `rotate(${deg}deg)`;
    const rad = deg * Math.PI / 180, dy = Math.sin(rad) * 170;
    panL.style.transform = `translate(0px, ${-dy}px) rotate(${-deg}deg)`; panL.style.transformOrigin = '90px 70px';
    panR.style.transform = `translate(0px, ${dy}px) rotate(${-deg}deg)`; panR.style.transformOrigin = '430px 70px';
  }
  function show(key) {
    const e = E[key];
    $('#jTitle').textContent = e.t; $('#jRef').textContent = e.ref; $('#jNote').textContent = e.note;
    const dr = e.rows.reduce((s, r) => s + r[1], 0), cr = e.rows.reduce((s, r) => s + r[2], 0);
    rows.replaceChildren(...e.rows.map(([a, d, c], i) => {
      const tr = document.createElement('tr'); if (c) tr.className = 'cr'; tr.style.animationDelay = `${i * 0.08}s`;
      tr.innerHTML = `<td></td><td>${d ? money(d) : ''}</td><td>${c ? money(c) : ''}</td>`;
      tr.firstChild.textContent = a; return tr;
    }));
    $('#jDr').textContent = money(dr); $('#jCr').textContent = money(cr);
    weights(wL, e.rows.filter((r) => r[1]).map((r) => [r[0], r[1]]), 90);
    weights(wR, e.rows.filter((r) => r[2]).map((r) => [r[0], r[2]]), 430);
    clearTimeout(timer);
    if (reduce) { tilt(0); state.textContent = 'Balanced'; state.classList.remove('tipping'); return; }
    // debits land first and tip the beam, then the credits bring it level
    tilt(-9); state.textContent = 'Debits posted…'; state.classList.add('tipping');
    timer = setTimeout(() => { tilt(0); state.textContent = `Balanced at BDT ${money(dr)}`; state.classList.remove('tipping'); }, 650);
  }
  $$('.ev').forEach((b) => b.addEventListener('click', () => {
    $$('.ev').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    show(b.dataset.ev);
  }));
  // show the first entry the first time the scale scrolls into view
  let shown = false;
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting && !shown) { shown = true; show('sale'); o.disconnect(); } }, { threshold: 0.35 }).observe($('.books-grid'));
}

// ---------- roles ----------
{
  const ALL = ['Dashboard', 'Point of sale', 'Orders', 'Customers', 'Products', 'Stock', 'Employees', 'Attendance', 'Leave', 'Payroll', 'Expenses', 'Ledger', 'Reports', 'Branches', 'Roles', 'Audit log'];
  const R = {
    owner: ['Business owner', 'Everything in the business, including billing, branches and who can do what. The only role that cannot be removed.', ALL],
    admin: ['Business admin', 'Runs the business day to day for the owner: every module, every branch, but not the owner seat.', ALL],
    branch: ['Branch manager', 'Runs one branch: sales, stock, staff and approvals, but only for the branches they are given.', ['Dashboard', 'Point of sale', 'Orders', 'Customers', 'Products', 'Stock', 'Employees', 'Attendance', 'Leave', 'Expenses', 'Reports']],
    salesm: ['Sales manager', 'Leads the counter and the order desk, gives discounts and handles returns.', ['Dashboard', 'Point of sale', 'Orders', 'Customers', 'Products', 'Reports']],
    staff: ['Sales staff', 'Takes orders and serves customers on the floor.', ['Point of sale', 'Orders', 'Customers', 'Products']],
    cashier: ['Cashier', 'Rings up sales and takes payments at the till. Sees nothing they do not need to.', ['Point of sale', 'Customers']],
    stock: ['Inventory manager', 'Keeps the catalogue right and the shelves full: products, warehouses, transfers and counts.', ['Dashboard', 'Products', 'Stock', 'Reports']],
    hr: ['HR manager', 'Looks after people: staff records, attendance, leave approvals and the monthly payroll.', ['Employees', 'Attendance', 'Leave', 'Payroll']],
    acct: ['Accountant', 'Keeps the books: approves expenses, posts manual journals and runs the financial reports.', ['Dashboard', 'Orders', 'Expenses', 'Ledger', 'Payroll', 'Reports']],
    emp: ['Employee', 'Their own corner: check attendance, ask for leave and see their payslips.', ['Attendance', 'Leave']],
  };
  const tags = $$('.tag');
  function show(key, tag) {
    const [name, text, mods] = R[key];
    $('#roleName').textContent = name; $('#roleText').textContent = text;
    $('#roleMods').replaceChildren(...ALL.map((m) => { const li = document.createElement('li'); li.textContent = m; if (!mods.includes(m)) { li.className = 'no'; li.setAttribute('aria-label', m + ', no access'); } return li; }));
    tags.forEach((t) => t.setAttribute('aria-pressed', String(t === tag)));
    if (!reduce) { tag.classList.remove('swing'); void tag.offsetWidth; tag.classList.add('swing'); }
  }
  tags.forEach((t) => t.addEventListener('click', () => show(t.dataset.role, t)));
  show('owner', tags[0]);
}

// ---------- install terminal ----------
{
  const T = {
    docker: [
      ['c', '# one container serves the React app and the Laravel API'],
      ['p', 'git clone https://github.com/hellosifat-dev/Bos && cd Bos'],
      ['p', 'docker build -t bos .'],
      ['p', 'docker run -d -p 8080:8080 \\\n    -e APP_KEY=base64:... -e APP_URL=https://bos.example.com \\\n    -e DB_CONNECTION=pgsql -e DB_HOST=db -e DB_DATABASE=bos \\\n    -e DB_USERNAME=bos -e DB_PASSWORD=... bos'],
      ['o', 'Migrations ran. php-fpm and nginx are up on :8080.'],
    ],
    debian: [
      ['c', '# Debian 12 or 13, as root, on a fresh machine'],
      ['p', 'git clone https://github.com/hellosifat-dev/Bos /opt/bos'],
      ['p', 'bash /opt/bos/install.sh'],
      ['o', 'Installing PHP 8.3, PostgreSQL, nginx and Node…\nBuilding the front end… creating the database…\nDone. Open https://your-domain and create the first account.'],
    ],
    demo: [
      ['c', '# a self-resetting demo shop on SQLite, like bos-demo.sifat.codes'],
      ['p', 'docker run -d -p 8080:8080 -e BOS_DEMO=true \\\n    -e DB_CONNECTION=sqlite -e APP_KEY=base64:... bos'],
      ['o', 'Seeding Rahim Traders: 3 branches, 16 products, 6 weeks of sales…\nDemo ready. Sign in as demo@bos.sifat.codes.\nResets every night at 04:00; new sales every hour.'],
    ],
  };
  const code = $('#termCode'), panel = $('#p-term');
  let run = 0;
  async function type(key) {
    const my = ++run;
    code.replaceChildren();
    for (const [kind, text] of T[key]) {
      const line = document.createElement('span');
      if (kind === 'c') line.className = 'c';
      if (kind === 'p') { const p = document.createElement('span'); p.className = 'p'; p.textContent = '$ '; code.append(p); }
      code.append(line, '\n');
      if (reduce || kind !== 'p') { line.textContent = text; if (!reduce) await wait(kind === 'o' ? 260 : 120); }
      else { for (let i = 1; i <= text.length; i += 2) { if (my !== run) return; line.textContent = text.slice(0, i); await wait(14); } line.textContent = text; await wait(180); }
      if (my !== run) return;
    }
    const caret = document.createElement('span'); caret.className = 'caret'; code.append(caret);
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  tabs($('.term-tabs'), (t) => { panel.setAttribute('aria-labelledby', t.id); type(t.dataset.term); });
  let started = false;
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting && !started) { started = true; type('docker'); o.disconnect(); } }, { threshold: 0.3 }).observe(panel);
}

// ---------- 3D stage ----------
const canvas = $('#stage'), fallback = $('#stageFallback');
function noStage() { canvas.hidden = true; fallback.hidden = false; addSale({ total: 1040.25 }); }
let gl = null;
try { gl = canvas.getContext('webgl2'); } catch (e) { gl = null; }
if (!gl) noStage();
else {
  // drop the probe context so three.js can make its own
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const fresh = canvas.cloneNode(); canvas.replaceWith(fresh);
  import('./scene.js')
    .then(({ startStage }) => {
      const ok = startStage({ canvas: fresh, fallback, steps, story: $('#story'), onSale: addSale });
      if (!ok) addSale({ total: 1040.25 });
    })
    .catch(() => { fresh.hidden = true; fallback.hidden = false; addSale({ total: 1040.25 }); });
}
