// The BOS stage: a counter whose terminal prints receipts, a stock shelf, the ledger and two more branches.
// One receipt travels through the story as the page scrolls.
import * as THREE from '../vendor/three.min.js';
import { RoundedBoxGeometry, RoomEnvironment } from '../vendor/three.min.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const money = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

export const BASKETS = [
  { no: 'POS-000258', branch: 'Gulshan', cashier: 'Karim', time: '11:42', items: [['Miniket rice 5 kg', 1, 425], ['Soybean oil 1 L', 2, 190], ['Red lentils 1 kg', 1, 135], ['Lux soap 100 g', 3, 55]] },
  { no: 'POS-000259', branch: 'Mirpur', cashier: 'Nadia', time: '11:48', items: [['Tea leaves 400 g', 1, 260], ['Sugar 1 kg', 2, 130], ['Biscuits 200 g', 4, 40]] },
  { no: 'POS-000260', branch: 'Chattogram', cashier: 'Tanvir', time: '11:55', items: [['Atta flour 2 kg', 1, 150], ['Milk powder 500 g', 1, 420], ['Eggs, dozen', 1, 155]] },
  { no: 'POS-000261', branch: 'Gulshan', cashier: 'Karim', time: '12:03', items: [['Detergent 1 kg', 1, 210], ['Toothpaste 100 g', 2, 95], ['Shampoo 340 ml', 1, 340]] },
];
for (const b of BASKETS) {
  b.sub = b.items.reduce((s, [, q, p]) => s + q * p, 0);
  b.vat = Math.round(b.sub * 5) / 100;
  b.total = b.sub + b.vat;
}

// ---------- canvas textures ----------
const RW = 512, RH = 1600;           // receipt canvas
const RL = 0.62 * RH / RW;           // receipt length in world units
function texture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function dashed(ctx, y, w) { ctx.save(); ctx.strokeStyle = '#9aa6b4'; ctx.setLineDash([10, 8]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(28, y); ctx.lineTo(w - 28, y); ctx.stroke(); ctx.restore(); }
function drawReceipt(ctx, b) {
  ctx.fillStyle = '#f4f6f3'; ctx.fillRect(0, 0, RW, RH);
  // torn top edge
  ctx.fillStyle = '#0e1b2c';
  ctx.beginPath(); ctx.moveTo(0, 0);
  for (let x = 0; x <= RW; x += 16) ctx.lineTo(x, x % 32 ? 12 : 2);
  ctx.lineTo(RW, 0); ctx.fill();
  const M = '"JetBrains Mono", Consolas, monospace';
  const ink = '#15202e', mute = '#5d6b7c';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink; ctx.textAlign = 'center';
  ctx.font = `700 40px ${M}`; ctx.fillText('RAHIM TRADERS', RW / 2, 92);
  ctx.font = `400 23px ${M}`; ctx.fillStyle = mute;
  ctx.fillText(`${b.branch} branch`, RW / 2, 132);
  ctx.fillText('VAT reg. 0012-3456-7', RW / 2, 164);
  dashed(ctx, 196, RW);
  ctx.textAlign = 'left'; ctx.fillStyle = ink; ctx.font = `500 23px ${M}`;
  ctx.fillText(b.no, 30, 236);
  ctx.textAlign = 'right'; ctx.fillText(`20 Dec  ${b.time}`, RW - 30, 236);
  ctx.textAlign = 'left'; ctx.fillStyle = mute; ctx.font = `400 22px ${M}`;
  ctx.fillText(`Cashier: ${b.cashier}`, 30, 270);
  dashed(ctx, 300, RW);
  let y = 350;
  for (const [name, q, p] of b.items) {
    ctx.textAlign = 'left'; ctx.fillStyle = ink; ctx.font = `500 25px ${M}`; ctx.fillText(name, 30, y);
    ctx.fillStyle = mute; ctx.font = `400 22px ${M}`; ctx.fillText(`  ${q} x ${money(p)}`, 30, y + 34);
    ctx.textAlign = 'right'; ctx.fillStyle = ink; ctx.font = `500 24px ${M}`; ctx.fillText(money(q * p), RW - 30, y + 34);
    y += 86;
  }
  dashed(ctx, y - 18, RW); y += 26;
  const row = (l, r, big) => {
    ctx.font = big ? `700 34px ${M}` : `400 24px ${M}`; ctx.fillStyle = ink;
    ctx.textAlign = 'left'; ctx.fillText(l, 30, y); ctx.textAlign = 'right'; ctx.fillText(r, RW - 30, y); y += big ? 54 : 38;
  };
  row('Subtotal', money(b.sub)); row('VAT 5%', money(b.vat)); y += 8;
  row('TOTAL BDT', money(b.total), true);
  row('Paid, cash', money(Math.ceil(b.total / 100) * 100)); row('Change', money(Math.ceil(b.total / 100) * 100 - b.total));
  dashed(ctx, y - 8, RW); y += 40;
  // barcode
  let x = 70, seed = b.no.charCodeAt(9) * 7 + 3;
  ctx.fillStyle = ink;
  while (x < RW - 70) { seed = (seed * 9301 + 49297) % 233280; const w = 2 + (seed % 4) * 2; ctx.fillRect(x, y, w, 90); x += w + 3 + (seed % 3) * 2; }
  y += 130;
  ctx.textAlign = 'center'; ctx.font = `500 24px ${M}`; ctx.fillText('Thank you, come again', RW / 2, y);
  ctx.fillStyle = '#2f5bea'; ctx.font = `500 21px ${M}`; ctx.fillText('Posted to the ledger: JE-0418', RW / 2, y + 40);
}
function drawScreen(ctx, b, state) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = '#0b1624'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#7f93ad'; ctx.font = '500 26px "Instrument Sans", sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`${b.branch}, counter 1`, 28, 46);
  ctx.textAlign = 'right'; ctx.fillText(b.no, w - 28, 46);
  ctx.fillStyle = '#8fe3c5'; ctx.font = '700 60px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
  ctx.fillText(`BDT ${money(b.total)}`, 28, 150);
  ctx.fillStyle = state === 'paid' ? '#8fe3c5' : '#f2c14e'; ctx.font = '600 28px "Instrument Sans", sans-serif';
  ctx.fillText(state === 'paid' ? 'Paid in cash, printing receipt' : 'Waiting for payment', 28, 214);
  ctx.fillStyle = '#1d3048'; ctx.fillRect(28, 246, w - 56, 8);
  ctx.fillStyle = '#2f5bea'; ctx.fillRect(28, 246, (w - 56) * (state === 'paid' ? 1 : 0.4), 8);
}
const ENTRY = (b) => [
  ['Cash in hand', b.total, 0], ['Sales revenue', 0, b.sub], ['VAT payable', 0, b.vat],
  ['Cost of goods sold', Math.round(b.sub * 0.72), 0], ['Inventory', 0, Math.round(b.sub * 0.72)],
];
function drawPage(ctx, b, rows, left) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = '#fbfcfa'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#dbe5de'; ctx.lineWidth = 2;
  for (let y = 120; y < h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.strokeStyle = '#e9b8b4'; ctx.beginPath(); ctx.moveTo(left ? w - 90 : 90, 0); ctx.lineTo(left ? w - 90 : 90, h); ctx.stroke();
  const M = '"JetBrains Mono", monospace';
  if (left) {
    ctx.fillStyle = '#0e1b2c'; ctx.font = '700 58px "Bricolage Grotesque", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('General ledger', 50, 92);
    ctx.font = `400 30px ${M}`; ctx.fillStyle = '#8b97a6';
    const old = [['JE-0415', 'Sale POS-000255', '257.25'], ['JE-0416', 'Rent, December', '65,000.00'], ['JE-0417', 'Payment, Hasan', '1,500.00']];
    old.forEach(([n, t, a], i) => { const y = 176 + i * 128; ctx.fillText(`${n}  ${t}`, 50, y); ctx.textAlign = 'right'; ctx.fillText(a, w - 110, y + 64); ctx.textAlign = 'left'; });
    return;
  }
  ctx.fillStyle = '#0e1b2c'; ctx.font = `700 34px ${M}`; ctx.textAlign = 'left';
  ctx.fillText(`JE-0418  Sale ${b.no}`, 120, 92);
  const e = ENTRY(b);
  ctx.font = `500 30px ${M}`;
  for (let i = 0; i < Math.min(rows, e.length); i++) {
    const [acc, dr, cr] = e[i], y = 176 + i * 64;
    ctx.fillStyle = '#15202e'; ctx.textAlign = 'left'; ctx.fillText(cr ? `   ${acc}` : acc, 120, y);
    ctx.textAlign = 'right';
    if (dr) { ctx.fillStyle = '#15202e'; ctx.fillText(money(dr), w - 240, y); }
    if (cr) { ctx.fillStyle = '#15202e'; ctx.fillText(money(cr), w - 40, y); }
  }
  if (rows > e.length) {
    const y = 176 + e.length * 64 + 20, dr = e.reduce((s, r) => s + r[1], 0);
    ctx.strokeStyle = '#0e1b2c'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(120, y - 40); ctx.lineTo(w - 30, y - 40); ctx.stroke();
    ctx.fillStyle = '#148a6b'; ctx.textAlign = 'left'; ctx.font = `700 30px ${M}`; ctx.fillText('Balanced', 120, y);
    ctx.textAlign = 'right'; ctx.fillText(money(dr), w - 240, y); ctx.fillText(money(dr), w - 40, y);
  }
}
function label(text, color = '#e9eef5', bg = 'rgba(26,44,68,.92)') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.font = '700 54px "Bricolage Grotesque", sans-serif';
  const w = Math.min(500, x.measureText(text).width + 60);
  x.fillStyle = bg; x.beginPath(); x.roundRect((512 - w) / 2, 14, w, 100, 50); x.fill();
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 66);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(c), transparent: true, depthWrite: false }));
  s.scale.set(1.6, 0.4, 1);
  return s;
}

// ---------- the scene ----------
export function startStage({ canvas, fallback, steps, story, onSale }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) { renderer = null; }
  if (!renderer || !renderer.getContext()) { canvas.hidden = true; fallback.hidden = false; return null; }

  const phone = () => innerWidth < 760;
  let maxDpr = phone() ? 1.5 : 1.75, dpr = Math.min(devicePixelRatio || 1, maxDpr);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x0e1b2c, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0e1b2c, 9, 26);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-3, 6, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7ea2ff, 1.4); rim.position.set(4, 2, -5); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xbcd0ff, 0x0e1b2c, 0.5));

  const root = new THREE.Group(); scene.add(root);
  const mat = {
    slab: new THREE.MeshStandardMaterial({ color: 0x1f3550, roughness: 0.75, metalness: 0.05 }),
    slabEdge: new THREE.MeshStandardMaterial({ color: 0x2f5bea, roughness: 0.4, metalness: 0.1 }),
    body: new THREE.MeshStandardMaterial({ color: 0x2a3d57, roughness: 0.45, metalness: 0.25 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0b1624, roughness: 0.6 }),
    keyM: new THREE.MeshStandardMaterial({ color: 0xdfe6ef, roughness: 0.5 }),
    keyB: new THREE.MeshStandardMaterial({ color: 0x2f5bea, roughness: 0.4 }),
    card: new THREE.MeshStandardMaterial({ color: 0xc69a62, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x3a5070, roughness: 0.7 }),
    cover: new THREE.MeshStandardMaterial({ color: 0x2347c4, roughness: 0.55 }),
    page: new THREE.MeshStandardMaterial({ color: 0xf4f6f3, roughness: 0.95 }),
  };

  function slab(w, d) {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new RoundedBoxGeometry(w, 0.16, d, 3, 0.05), mat.slab); top.position.y = -0.26; g.add(top);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, 0.025, 0.02), mat.slabEdge); edge.position.set(0, -0.19, d / 2 + 0.001); g.add(edge);
    return g;
  }
  function makeTerminal() {
    const g = new THREE.Group();
    g.add(slab(2.6, 1.7));
    const base = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.36, 1.2, 4, 0.08), mat.body); base.position.y = 0; g.add(base);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.035, 0.02), mat.dark); slot.position.set(0, 0.11, 0.6); g.add(slot);
    const keys = new THREE.InstancedMesh(new RoundedBoxGeometry(0.17, 0.05, 0.13, 2, 0.02), mat.keyM, 12);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 12; i++) { m4.makeTranslation(-0.36 + (i % 4) * 0.24, 0.195, 0.05 + Math.floor(i / 4) * 0.17); keys.setMatrixAt(i, m4); }
    g.add(keys);
    const enter = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.05, 0.13, 2, 0.02), mat.keyB); enter.position.set(0.5, 0.195, 0.39); g.add(enter);
    const head = new THREE.Group(); head.position.set(0, 0.2, -0.42); head.rotation.x = -0.32; g.add(head);
    const housing = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.86, 0.12, 4, 0.05), mat.body); housing.position.y = 0.44; head.add(housing);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.3, 16), mat.body); neck.position.y = 0.05; head.add(neck);
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 300;
    const screenTex = texture(sc);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
    screen.position.set(0, 0.44, 0.062); head.add(screen);
    return { g, sc, screenTex };
  }

  // Main counter (Gulshan) with the printing receipt
  const main = makeTerminal(); root.add(main.g);
  const rc = document.createElement('canvas'); rc.width = RW; rc.height = RH;
  const rctx = rc.getContext('2d');
  const receiptTex = texture(rc);
  const N = 160;
  const rGeo = new THREE.BufferGeometry();
  const rPos = new Float32Array((N + 1) * 2 * 3), rUv = new Float32Array((N + 1) * 2 * 2), idx = [];
  for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  rGeo.setIndex(idx);
  rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  rGeo.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
  const rMat = new THREE.MeshStandardMaterial({ map: receiptTex, side: THREE.DoubleSide, roughness: 0.92, transparent: true });
  const receipt = new THREE.Mesh(rGeo, rMat);
  receipt.position.set(0, 0.11, 0.6);
  main.g.add(receipt);
  // path of the paper: forward out of the slot, over the counter edge, down, curling at the end
  const path = [];
  { let y = 0, z = 0; const ds = RL / N;
    for (let i = 0; i <= N; i++) { const s = i * ds; path.push([y, z, s]);
      const a = (Math.PI / 2) * smooth(0.1, 0.5, s) + Math.max(0, s - 1.35) * 1.5; y -= Math.sin(a) * ds; z += Math.cos(a) * ds; } }
  const HW = 0.31;
  function shapeReceipt(p, t) {
    for (let i = 0; i <= N; i++) {
      const si = Math.min(i * RL / N, p), j = clamp(Math.round(si / RL * N), 0, N);
      const [y, z, s] = path[j];
      const sway = reduce ? 0 : Math.sin(t * 1.4 + s * 2.2) * 0.012 * s;
      for (let k = 0; k < 2; k++) {
        const o = (i * 2 + k) * 3;
        rPos[o] = (k ? HW : -HW) + sway; rPos[o + 1] = y; rPos[o + 2] = z;
        const u = (i * 2 + k) * 2; rUv[u] = k; rUv[u + 1] = 1 - si / RL;
      }
    }
    rGeo.attributes.position.needsUpdate = true; rGeo.attributes.uv.needsUpdate = true;
    rGeo.computeVertexNormals(); rGeo.computeBoundingSphere();
  }

  // Stock shelf
  const S = new THREE.Vector3(-3.7, 0, -1.7);
  const shelf = new THREE.Group(); shelf.position.copy(S); root.add(shelf);
  shelf.add(slab(2.6, 1.4));
  for (const x of [-1.05, 1.05]) { const up = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.9, 0.7), mat.wood); up.position.set(x, 0.77, 0); shelf.add(up); }
  const boxes = new THREE.InstancedMesh(new RoundedBoxGeometry(0.38, 0.32, 0.5, 2, 0.02), mat.card, 11);
  { const m = new THREE.Matrix4(); let n = 0;
    for (let b = 0; b < 3; b++) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.05, 0.7), mat.wood); board.position.set(0, 0.0 + b * 0.62, 0); shelf.add(board);
      for (let c = 0; c < 4; c++) { if (b === 1 && c === 2) continue; m.makeTranslation(-0.69 + c * 0.46, 0.19 + b * 0.62, 0.02); boxes.setMatrixAt(n++, m); } } }
  shelf.add(boxes);
  const picked = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.32, 0.5, 2, 0.02), mat.card.clone());
  picked.material.transparent = true; picked.position.set(0.23, 0.81, 0.02); shelf.add(picked);
  const stockLabel = label('Rice 5 kg: 24 → 23'); stockLabel.position.set(0, 2.15, 0.3); shelf.add(stockLabel);

  // Ledger book on its desk
  const B = new THREE.Vector3(3.5, 0, 0.5);
  const book = new THREE.Group(); book.position.copy(B); root.add(book);
  book.add(slab(3.0, 2.4));
  const lc = document.createElement('canvas'); lc.width = 1024; lc.height = 1400;
  const pc = document.createElement('canvas'); pc.width = 1024; pc.height = 1400;
  const leftTex = texture(lc), pageTex = texture(pc);
  for (const side of [-1, 1]) {
    const half = new THREE.Group(); half.position.x = side * 0.02; half.rotation.z = side * -0.05; book.add(half);
    const cov = new THREE.Mesh(new RoundedBoxGeometry(1.25, 0.04, 1.8, 2, 0.015), mat.cover); cov.position.set(side * 0.64, -0.16, 0); half.add(cov);
    const pages = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.1, 1.72), mat.page); pages.position.set(side * 0.62, -0.09, 0); half.add(pages);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.72), new THREE.MeshStandardMaterial({ map: side < 0 ? leftTex : pageTex, roughness: 0.95 }));
    face.rotation.x = -Math.PI / 2; face.position.set(side * 0.62, -0.039, 0); half.add(face);
  }
  const ledgerLabel = label('One ledger'); ledgerLabel.position.set(0, 1.0, 0); book.add(ledgerLabel);
  // the receipt, landed on the ledger
  const flat = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.44 * RL / 0.62), new THREE.MeshStandardMaterial({ map: receiptTex, roughness: 0.9, transparent: true, opacity: 0 }));
  flat.rotation.set(-Math.PI / 2, 0, 0.25); book.add(flat);

  // Two more branches
  const branches = [
    { name: 'Gulshan', g: main.g, slot: new THREE.Vector3(0, 0.11, 0.6) },
  ];
  for (const [name, x, z, ry] of [['Mirpur', 7.2, -4.6, -0.5], ['Chattogram', -1.4, -6.4, 0.25]]) {
    const t = makeTerminal(); t.g.position.set(x, 0, z); t.g.rotation.y = ry; root.add(t.g);
    branches.push({ name, g: t.g, slot: new THREE.Vector3(0, 0.11, 0.6), t });
  }
  const tubes = [], pulses = [], labels = [];
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x7ea2ff, transparent: true, opacity: 0, toneMapped: false });
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0, toneMapped: false });
  const bookTop = B.clone().add(new THREE.Vector3(0, 0.05, 0));
  for (const br of branches) {
    br.g.updateMatrixWorld(true);
    const a = br.g.localToWorld(new THREE.Vector3(0, 0.25, -0.2));
    const mid = a.clone().lerp(bookTop, 0.5); mid.y += 2.4;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, bookTop);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.014, 6), lineMat); root.add(tube); tubes.push(tube);
    for (let k = 0; k < 3; k++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), pulseMat); p.userData = { curve, off: k / 3 }; root.add(p); pulses.push(p); }
    const l = label(br.name); l.position.copy(br.g.localToWorld(new THREE.Vector3(0, 1.7, 0))); l.material.opacity = 0; root.add(l); labels.push(l);
  }

  // ---------- receipt life cycle ----------
  let bi = 0, printed = 0, hold = 0, fade = 1, rowsShown = -1;
  function loadBasket(i) {
    const b = BASKETS[i];
    drawReceipt(rctx, b); receiptTex.needsUpdate = true;
    drawScreen(main.sc.getContext('2d'), b, 'paid'); main.screenTex.needsUpdate = true;
  }
  function paintBranchScreens() {
    branches.slice(1).forEach((br, i) => { drawScreen(br.t.sc.getContext('2d'), BASKETS[i + 1], 'waiting'); br.t.screenTex.needsUpdate = true; });
  }
  function paintPages(rows) {
    if (rows === rowsShown) return; rowsShown = rows;
    drawPage(pc.getContext('2d'), BASKETS[0], rows, false); pageTex.needsUpdate = true;
  }
  function paintAll() {
    loadBasket(bi); paintBranchScreens();
    drawPage(lc.getContext('2d'), BASKETS[0], 0, true); leftTex.needsUpdate = true;
    rowsShown = -1; paintPages(0);
  }
  paintAll();
  // Fonts may arrive after the first paint: draw again once they are ready.
  document.fonts?.ready.then(() => paintAll());

  // ---------- camera path ----------
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const K = [
    { p: V(-1.9, 1.35, 4.7), l: V(0.15, -0.2, 0.35) },    // hero
    { p: V(1.7, 0.75, 3.0), l: V(0, -0.25, 0.45) },       // at the counter
    { p: V(-1.6, 1.7, 2.6), l: V(-3.7, 0.8, -1.7) },      // shelf
    { p: V(3.2, 2.7, 2.9), l: V(3.5, -0.1, 0.5) },        // ledger
    { p: V(1.2, 8.2, 9.6), l: V(1.8, -0.4, -2.4) },       // all branches
  ];
  const camPos = K[0].p.clone(), camLook = K[0].l.clone(), tp = new THREE.Vector3(), tl = new THREE.Vector3();
  let anchors = [];
  function measure() {
    const y0 = scrollY;
    anchors = [innerHeight / 2, ...steps.map((s) => { const r = s.getBoundingClientRect(); return r.top + y0 + r.height / 2; })];
  }
  function progress() {
    const c = scrollY + innerHeight / 2;
    if (c <= anchors[0]) return 0;
    for (let i = 0; i < anchors.length - 1; i++) if (c < anchors[i + 1]) return i + (c - anchors[i]) / (anchors[i + 1] - anchors[i]);
    return anchors.length - 1;
  }
  function target(q) {
    const i = Math.min(K.length - 2, Math.floor(q)), f = smooth(0, 1, q - i);
    tp.copy(K[i].p).lerp(K[i + 1].p, f); tl.copy(K[i].l).lerp(K[i + 1].l, f);
  }

  // text sits on the left on wide screens (more so in the story), at the bottom on phones
  let lastOff = -1;
  function applyOffset(q) {
    const w = innerWidth, h = innerHeight, k = w >= 760 ? 0.15 + 0.07 * smooth(0.3, 1, q) : 0;
    if (Math.abs(k - lastOff) < 0.002) return; lastOff = k;
    if (w >= 760) camera.setViewOffset(w, h, -w * k, 0, w, h); else camera.setViewOffset(w, h, 0, h * 0.24, w, h);
    camera.updateProjectionMatrix();
  }
  // ---------- size and view offset (text on the left on wide screens, at the bottom on phones) ----------
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    lastOff = -1; applyOffset(progress());
    camera.fov = w < 760 ? 58 : 36;
    K[0].p.set(w < 760 ? -0.9 : -1.9, w < 760 ? 1.7 : 1.35, w < 760 ? 5.4 : 4.7);
    camera.updateProjectionMatrix();
    measure();
  }
  resize();
  addEventListener('resize', resize);
  new ResizeObserver(measure).observe(document.body);

  // ---------- pointer ----------
  let px = 0, py = 0, rx = 0, ry = 0;
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; } }, { passive: true });

  // ---------- loop ----------
  let last = performance.now(), running = false, visible = true, slow = 0, t = 0;
  const storyEnd = () => story.getBoundingClientRect().bottom > 0;
  function frame(now) {
    running = false;
    if (!visible || document.hidden) return;
    const dt = clamp((now - last) / 1000, 0, 0.05); last = now; t += dt;
    const q = progress();

    // receipt: print, hold, tear off, next sale (only at the hero); fully printed further down
    if (q < 0.55 && !reduce) {
      if (fade < 1) { fade = Math.min(1, fade + dt * 3); }
      if (printed < RL) { printed = Math.min(RL, printed + dt * 0.75); if (printed >= RL) onSale?.(BASKETS[bi]); }
      else if ((hold += dt) > 1.6) {
        rMat.opacity -= dt * 2.6; receipt.position.y -= dt * 0.5;
        if (rMat.opacity <= 0) { bi = (bi + 1) % BASKETS.length; loadBasket(bi); printed = 0; hold = 0; rMat.opacity = 1; receipt.position.y = 0.11; }
      }
    } else if (printed < RL || rMat.opacity < 1) {
      if (bi !== 0) { bi = 0; loadBasket(0); }
      printed = RL; rMat.opacity = 1; receipt.position.y = 0.11; hold = 0;
    }
    shapeReceipt(printed, t);

    // shelf: the box leaves
    const s1 = smooth(1.35, 2.0, q);
    picked.position.set(0.23 + s1 * 0.5, 0.81 + s1 * 1.5, 0.02 + s1 * 0.35); picked.rotation.set(s1 * 0.6, s1 * 0.9, 0);
    picked.material.opacity = 1 - smooth(1.7, 2.1, q);
    stockLabel.material.opacity = smooth(1.3, 1.8, q) * (1 - smooth(2.4, 2.8, q));

    // ledger: the receipt lands, the entry writes itself
    const s2 = smooth(2.2, 2.75, q);
    flat.material.opacity = s2; flat.position.set(-0.55 + (1 - s2) * -0.6, -0.03 + (1 - s2) * 0.9, 0.35);
    paintPages(Math.floor(clamp((q - 2.45) / 0.5) * 6));
    ledgerLabel.material.opacity = smooth(3.2, 3.7, q);

    // branches: lines and pulses into the one ledger
    const s3 = smooth(3.1, 3.7, q);
    lineMat.opacity = s3 * 0.75; pulseMat.opacity = s3;
    for (const p of pulses) { const u = (t * 0.32 + p.userData.off) % 1; p.position.copy(p.userData.curve.getPoint(u)); }
    for (const l of labels) l.material.opacity = s3;
    // keep the far branches in the fog until the camera pulls back to show them
    const s4 = smooth(2.9, 3.8, q);
    scene.fog.near = 5 + s4 * 9; scene.fog.far = 10.5 + s4 * 20;

    // camera
    applyOffset(q);
    target(q);
    const k = reduce ? 1 : 1 - Math.exp(-dt * 4);
    camPos.lerp(tp, k); camLook.lerp(tl, k);
    const hero = 1 - smooth(0, 0.8, q);
    rx += ((reduce ? 0 : py * 0.12 * hero) - rx) * 0.06; ry += ((reduce ? 0 : px * 0.4 * hero) - ry) * 0.06;
    root.rotation.set(rx, ry, 0);
    camera.position.copy(camPos); camera.lookAt(camLook);
    renderer.render(scene, camera);

    // quality: lower the pixel ratio if frames are slow
    if (dt > 0.024) { if (++slow > 50 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); resize(); slow = 0; } } else slow = Math.max(0, slow - 1);

    if (!reduce) request();
  }
  function request() { if (!running && visible) { running = true; requestAnimationFrame(frame); } }
  function check() { const v = storyEnd(); if (v !== visible) { visible = v; canvas.style.visibility = v ? 'visible' : 'hidden'; } if (visible) { last = performance.now(); request(); } }
  addEventListener('scroll', check, { passive: true });
  document.addEventListener('visibilitychange', check);
  if (reduce) { addEventListener('scroll', () => request(), { passive: true }); onSale?.(BASKETS[0]); }
  check();
  return { renderer };
}
