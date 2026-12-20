// The BOS stage: a shop counter whose thermal printer feeds out a real receipt, the stock shelf,
// the back-office ledger and two more branches. One receipt travels through the story as the page scrolls.
// Scale: 1 unit is about 30 cm. The counter top is at y = 0, the floor at y = -2.9.
// Wood, leather, plaster and concrete textures: Poly Haven, CC0.
import * as THREE from '../vendor/three.min.js';
import { RoundedBoxGeometry, RoomEnvironment } from '../vendor/three.min.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const money = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeIn = (t) => t * t * t;
const FLOOR = -2.9;

export const BASKETS = [
  { no: 'POS-000258', branch: 'Gulshan', cashier: 'Karim', time: '11:42', items: [['Miniket rice 5 kg', 1, 425], ['Soybean oil 1 L', 2, 190], ['Red lentils 1 kg', 1, 135], ['Lux soap 100 g', 3, 55]] },
  { no: 'POS-000259', branch: 'Gulshan', cashier: 'Karim', time: '11:48', items: [['Tea leaves 400 g', 1, 260], ['Sugar 1 kg', 2, 130], ['Biscuits 200 g', 4, 40]] },
  { no: 'POS-000260', branch: 'Gulshan', cashier: 'Karim', time: '11:55', items: [['Atta flour 2 kg', 1, 150], ['Milk powder 500 g', 1, 420], ['Eggs, dozen', 1, 155]] },
  { no: 'POS-000261', branch: 'Gulshan', cashier: 'Karim', time: '12:03', items: [['Detergent 1 kg', 1, 210], ['Toothpaste 100 g', 2, 95], ['Shampoo 340 ml', 1, 340]] },
];
for (const b of BASKETS) {
  b.sub = b.items.reduce((s, [, q, p]) => s + q * p, 0);
  b.vat = Math.round(b.sub * 5) / 100;
  b.total = b.sub + b.vat;
}

// ---------- canvas drawings ----------
const RW = 512, RH = 1300;                // receipt canvas
const PW = 0.27;                          // 80 mm thermal paper
const RL = PW * RH / RW;                  // receipt length, about 30 cm
const M = '"JetBrains Mono", Consolas, monospace';
function texture(canvas, aniso = 8) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
function grain(ctx, w, h, amount, seed = 1) {
  // fine paper or card fibre
  let s = seed;
  for (let i = 0; i < w * h * amount; i++) {
    s = (s * 16807) % 2147483647;
    const x = s % w; s = (s * 16807) % 2147483647; const y = s % h;
    ctx.fillStyle = s % 2 ? 'rgba(0,0,0,.035)' : 'rgba(255,255,255,.05)';
    ctx.fillRect(x, y, 1 + (s % 3), 1);
  }
}
function dashed(ctx, y) { ctx.save(); ctx.strokeStyle = '#2b2f36'; ctx.setLineDash([9, 7]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(26, y); ctx.lineTo(RW - 26, y); ctx.stroke(); ctx.restore(); }
function drawReceipt(ctx, b) {
  // thermal paper: cool white, print in a slightly uneven dark grey
  ctx.fillStyle = '#eeefec'; ctx.fillRect(0, 0, RW, RH);
  grain(ctx, RW, RH, 0.02, b.no.charCodeAt(9));
  // printed upside down, so the customer can read it as it hangs from the printer
  ctx.save(); ctx.translate(RW, RH); ctx.rotate(Math.PI);
  const ink = 'rgba(28,30,34,.92)', mute = 'rgba(40,44,50,.72)';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink; ctx.textAlign = 'center';
  ctx.font = `700 42px ${M}`; ctx.fillText('RAHIM TRADERS', RW / 2, 96);
  ctx.font = `400 24px ${M}`; ctx.fillStyle = mute;
  ctx.fillText(`${b.branch} branch, Dhaka`, RW / 2, 138);
  ctx.fillText('VAT reg. 0012-3456-7', RW / 2, 170);
  dashed(ctx, 204);
  ctx.textAlign = 'left'; ctx.fillStyle = ink; ctx.font = `500 24px ${M}`;
  ctx.fillText(b.no, 26, 246);
  ctx.textAlign = 'right'; ctx.fillText(`20 Dec  ${b.time}`, RW - 26, 246);
  ctx.textAlign = 'left'; ctx.fillStyle = mute; ctx.font = `400 23px ${M}`;
  ctx.fillText(`Cashier: ${b.cashier}`, 26, 282);
  dashed(ctx, 314);
  let y = 366;
  for (const [name, q, p] of b.items) {
    ctx.textAlign = 'left'; ctx.fillStyle = ink; ctx.font = `500 26px ${M}`; ctx.fillText(name, 26, y);
    ctx.fillStyle = mute; ctx.font = `400 23px ${M}`; ctx.fillText(`  ${q} x ${money(p)}`, 26, y + 34);
    ctx.textAlign = 'right'; ctx.fillStyle = ink; ctx.font = `500 25px ${M}`; ctx.fillText(money(q * p), RW - 26, y + 34);
    y += 90;
  }
  dashed(ctx, y - 20); y += 28;
  const row = (l, r, big) => {
    ctx.font = big ? `700 36px ${M}` : `400 25px ${M}`; ctx.fillStyle = ink;
    ctx.textAlign = 'left'; ctx.fillText(l, 26, y); ctx.textAlign = 'right'; ctx.fillText(r, RW - 26, y); y += big ? 58 : 40;
  };
  const paid = Math.ceil(b.total / 100) * 100;
  row('Subtotal', money(b.sub)); row('VAT 5%', money(b.vat)); y += 8;
  row('TOTAL BDT', money(b.total), true);
  row('Cash', money(paid)); row('Change', money(paid - b.total));
  dashed(ctx, y - 8); y += 44;
  let x = 66, seed = b.no.charCodeAt(9) * 7 + 3;
  ctx.fillStyle = ink;
  while (x < RW - 66) { seed = (seed * 9301 + 49297) % 233280; const w = 2 + (seed % 4) * 2; ctx.fillRect(x, y, w, 96); x += w + 3 + (seed % 3) * 2; }
  y += 140;
  ctx.textAlign = 'center'; ctx.font = `500 25px ${M}`; ctx.fillText('Thank you, come again', RW / 2, y);
  ctx.fillStyle = mute; ctx.font = `400 22px ${M}`; ctx.fillText('Posted to the ledger: JE-0418', RW / 2, y + 40);
  ctx.restore();
}
function drawScreen(ctx, b, state) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f6f8fb'); g.addColorStop(1, '#e9edf3');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // side bar and cart: a light POS screen like the real app
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 120, h);
  ctx.fillStyle = '#3b6cf6'; ctx.beginPath(); ctx.roundRect(28, 24, 64, 64, 14); ctx.fill();
  ctx.fillStyle = '#dfe5ee'; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.roundRect(36, 130 + i * 74, 48, 48, 10); ctx.fill(); }
  ctx.fillStyle = '#5b6878'; ctx.font = '500 26px "Instrument Sans", sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(`${b.branch}, counter 1`, 150, 58);
  ctx.textAlign = 'right'; ctx.fillText(b.no, w - 34, 58);
  ctx.textAlign = 'left';
  b.items.slice(0, 4).forEach(([n, q, p], i) => {
    const y = 120 + i * 58;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(150, y - 36, w - 184, 48, 10); ctx.fill();
    ctx.fillStyle = '#1b2533'; ctx.font = '500 24px "Instrument Sans", sans-serif'; ctx.fillText(`${q} x ${n}`, 168, y - 4);
    ctx.textAlign = 'right'; ctx.fillText(money(q * p), w - 52, y - 4); ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#1b2533'; ctx.font = '700 48px "JetBrains Mono", monospace';
  ctx.fillText(`BDT ${money(b.total)}`, 150, h - 92);
  ctx.fillStyle = state === 'paid' ? '#148a6b' : '#3b6cf6';
  ctx.beginPath(); ctx.roundRect(150, h - 70, w - 184, 50, 12); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '600 26px "Instrument Sans", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(state === 'paid' ? 'Paid in cash, printing receipt' : 'Take payment', 150 + (w - 184) / 2, h - 36);
}
const ENTRY = (b) => [
  ['Cash in hand', b.total, 0], ['Sales revenue', 0, b.sub], ['VAT payable', 0, b.vat],
  ['Cost of goods sold', Math.round(b.sub * 0.72), 0], ['Inventory', 0, Math.round(b.sub * 0.72)],
];
function drawPage(ctx, b, rows, left) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = '#f3f1ea'; ctx.fillRect(0, 0, w, h);
  grain(ctx, w, h, 0.012, left ? 3 : 7);
  // a darker edge toward the spine
  const sg = ctx.createLinearGradient(left ? w : 0, 0, left ? w - 160 : 160, 0);
  sg.addColorStop(0, 'rgba(60,50,30,.22)'); sg.addColorStop(1, 'rgba(60,50,30,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(70,110,160,.28)'; ctx.lineWidth = 2;
  for (let y = 130; y < h - 40; y += 64) { ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(w - 40, y); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(190,70,60,.35)'; ctx.beginPath(); ctx.moveTo(left ? w - 250 : 112, 40); ctx.lineTo(left ? w - 250 : 112, h - 40); ctx.stroke();
  const pen = 'rgba(24,36,70,.9)';
  if (left) {
    ctx.fillStyle = pen; ctx.font = 'italic 600 46px Georgia, serif'; ctx.textAlign = 'left';
    ctx.fillText('General ledger, December', 60, 100);
    ctx.font = `400 28px ${M}`; ctx.fillStyle = 'rgba(30,40,60,.62)';
    const old = [['JE-0415', 'Sale POS-000255', '257.25'], ['JE-0416', 'Rent, December', '65,000.00'], ['JE-0417', 'Payment, Hasan', '1,500.00']];
    old.forEach(([n, t, a], i) => { const y = 186 + i * 128; ctx.textAlign = 'left'; ctx.fillText(`${n}  ${t}`, 60, y); ctx.textAlign = 'right'; ctx.fillText(a, w - 60, y + 64); });
    return;
  }
  ctx.fillStyle = pen; ctx.font = `700 32px ${M}`; ctx.textAlign = 'left';
  ctx.fillText(`JE-0418  Sale ${b.no}`, 130, 100);
  const e = ENTRY(b);
  ctx.font = `500 28px ${M}`;
  for (let i = 0; i < Math.min(rows, e.length); i++) {
    const [acc, dr, cr] = e[i], y = 186 + i * 64;
    ctx.fillStyle = pen; ctx.textAlign = 'left'; ctx.fillText(cr ? `   ${acc}` : acc, 130, y);
    ctx.textAlign = 'right';
    if (dr) ctx.fillText(money(dr), w - 230, y);
    if (cr) ctx.fillText(money(cr), w - 40, y);
  }
  if (rows > e.length) {
    const y = 186 + e.length * 64 + 20, dr = e.reduce((s, r) => s + r[1], 0);
    ctx.strokeStyle = pen; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(130, y - 42); ctx.lineTo(w - 30, y - 42); ctx.stroke();
    ctx.fillStyle = 'rgba(16,110,84,.95)'; ctx.textAlign = 'left'; ctx.font = `700 28px ${M}`; ctx.fillText('Balanced', 130, y);
    ctx.textAlign = 'right'; ctx.fillText(money(dr), w - 230, y); ctx.fillText(money(dr), w - 40, y);
  }
}
function drawCarton(ctx, name, seed) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = ['#b98d5c', '#b48757', '#bf9564'][seed % 3]; ctx.fillRect(0, 0, w, h);
  // corrugation ribs and fibre
  for (let x = 0; x < w; x += 6) { ctx.fillStyle = x % 12 ? 'rgba(0,0,0,.025)' : 'rgba(255,255,255,.03)'; ctx.fillRect(x, 0, 3, h); }
  grain(ctx, w, h, 0.03, seed + 11);
  // packing tape across the top
  ctx.fillStyle = 'rgba(214,190,150,.55)'; ctx.fillRect(0, 0, w, 34);
  ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(0, 6, w, 3);
  // printed brand in one ink colour
  ctx.fillStyle = 'rgba(60,40,25,.78)'; ctx.textAlign = 'center';
  ctx.font = '700 40px "Bricolage Grotesque", sans-serif'; ctx.fillText(name, w / 2, h * 0.52);
  ctx.font = '500 22px "Instrument Sans", sans-serif'; ctx.fillText('THIS SIDE UP  ↑↑', w / 2, h * 0.52 + 40);
  // edge wear
  const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(40,25,10,.22)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
}
function drawShelfTag(ctx, count) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = '#f7f7f2'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#3b6cf6'; ctx.fillRect(0, 0, 14, h);
  ctx.fillStyle = '#1b2533'; ctx.textAlign = 'left';
  ctx.font = '600 30px "Instrument Sans", sans-serif'; ctx.fillText('Miniket rice 5 kg', 32, 46);
  ctx.font = '500 22px "JetBrains Mono", monospace'; ctx.fillStyle = '#5b6878'; ctx.fillText('SKU RT-001  BDT 425.00', 32, 82);
  ctx.textAlign = 'right'; ctx.font = '700 42px "JetBrains Mono", monospace'; ctx.fillStyle = count < 24 ? '#c0392b' : '#1b2533';
  ctx.fillText(`${count} in stock`, w - 24, 110);
}
function drawSign(ctx, text) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = '#1b1f24'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#eef2f8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 84px "Bricolage Grotesque", sans-serif'; ctx.fillText(text, w / 2, h / 2 - 14);
  ctx.font = '500 34px "Instrument Sans", sans-serif'; ctx.fillStyle = '#8f99a8'; ctx.fillText('Rahim Traders', w / 2, h / 2 + 56);
}
function lightPool() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,236,205,.55)'); g.addColorStop(0.5, 'rgba(255,230,195,.16)'); g.addColorStop(1, 'rgba(255,230,195,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  return texture(c, 1);
}

// ---------- the scene ----------
export function startStage({ canvas, fallback, steps, story, onSale }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch (e) { renderer = null; }
  if (!renderer || !renderer.getContext()) { canvas.hidden = true; fallback.hidden = false; return null; }

  const phone = innerWidth < 760;
  let dpr = Math.min(devicePixelRatio || 1, phone ? 1.5 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x121417, 1);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x121417, 9, 26);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 80);

  // light: a warm key with soft shadows, a cool fill from the room, a rim from behind
  const key = new THREE.DirectionalLight(0xffeedd, 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.02; key.shadow.radius = 5;
  key.shadow.camera.near = 1; key.shadow.camera.far = 30;
  scene.add(key, key.target);
  scene.add(new THREE.HemisphereLight(0xc9d0da, 0x1a1712, 0.38));
  const rim = new THREE.DirectionalLight(0x9db6ff, 0.9); rim.position.set(5, 4, -7); scene.add(rim);

  // ---------- materials ----------
  const loader = new THREE.TextureLoader();
  function tex(file, srgb, rep = [1, 1]) {
    const t = loader.load(`tex/${file}`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); t.anisotropy = maxAniso;
    return t;
  }
  const oak = new THREE.MeshStandardMaterial({ map: tex('oak-diff.jpg', true, [1.6, 0.8]), normalMap: tex('oak-nor.jpg', false, [1.6, 0.8]), roughnessMap: tex('oak-rough.jpg', false, [1.6, 0.8]), roughness: 0.85, color: 0xd9c2a5 });
  const oakDesk = oak.clone();
  const paint = new THREE.MeshStandardMaterial({ color: 0x25292f, roughness: 0.62, metalness: 0.0 });
  const plaster = new THREE.MeshStandardMaterial({ map: tex('plaster-diff.jpg', true, [5, 2]), normalMap: tex('plaster-nor.jpg', false, [5, 2]), color: 0x4a4f57, roughness: 0.95 });
  const concrete = new THREE.MeshStandardMaterial({ map: tex('floor-diff.jpg', true, [14, 14]), roughnessMap: tex('floor-rough.jpg', false, [14, 14]), color: 0x8a8f96, roughness: 0.8 });
  const abs = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.58 });
  const absLight = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5 });
  const satin = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.32 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc3c8ce, metalness: 0.85, roughness: 0.38 });
  const powder = new THREE.MeshStandardMaterial({ color: 0x8d97a3, metalness: 0.35, roughness: 0.5 });
  const leather = new THREE.MeshStandardMaterial({ map: tex('leather-diff.jpg', true, [1, 1]), normalMap: tex('leather-nor.jpg', false, [1, 1]), color: 0x6e3f2a, roughness: 0.62 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xefeee8, roughness: 0.9 });
  const keyCap = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.45 });
  const groove = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.7 });

  const shadowy = (o) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
  const box = (w, h, d, r, mat, seg = 3) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, r), mat);

  // ---------- room ----------
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), concrete);
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; floor.receiveShadow = true; scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 6.4), plaster);
  wall.position.set(-0.5, FLOOR + 3.2, -4.6); wall.receiveShadow = true; scene.add(wall);
  const skirting = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.3, 0.06), paint); skirting.position.set(-0.5, FLOOR + 0.15, -4.56); scene.add(skirting);

  // ---------- counter ----------
  function makeCounter() {
    const g = new THREE.Group();
    const top = box(4.6, 0.14, 2.0, 0.035, oak, 4); top.position.y = -0.07; g.add(top);
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, -FLOOR - 0.14, 1.75), paint);
    body.position.set(0, (FLOOR - 0.14) / 2, -0.08); g.add(body);
    const kick = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.28, 1.7), abs); kick.position.set(0, FLOOR + 0.14, -0.04); g.add(kick);
    // vertical grooves in the front panel
    for (let i = -3; i <= 3; i++) { const gr = new THREE.Mesh(new THREE.BoxGeometry(0.012, -FLOOR - 0.6, 0.006), groove); gr.position.set(i * 0.6, (FLOOR - 0.14) / 2 + 0.1, 0.8); g.add(gr); }
    return shadowy(g);
  }
  function makeTerminal() {
    // an all-in-one touch POS: heavy base, short neck, 15-inch screen leaning back
    const g = new THREE.Group();
    const base = box(0.78, 0.1, 0.66, 0.035, abs, 4); base.position.y = 0.05; g.add(base);
    const foot = box(0.7, 0.012, 0.58, 0.004, satin); foot.position.y = 0.006; g.add(foot);
    const neck = box(0.2, 0.46, 0.1, 0.03, absLight); neck.position.set(0, 0.3, -0.16); neck.rotation.x = -0.16; g.add(neck);
    const head = new THREE.Group(); head.position.set(0, 0.5, -0.2); head.rotation.x = -0.3; g.add(head);
    const shell = box(1.24, 0.84, 0.08, 0.03, satin, 4); shell.position.y = 0.36; head.add(shell);
    const back = box(1.1, 0.7, 0.06, 0.04, abs, 3); back.position.set(0, 0.36, -0.05); head.add(back);
    const sc = document.createElement('canvas'); sc.width = 768; sc.height = 480;
    const screenTex = texture(sc, maxAniso);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 0.71), new THREE.MeshStandardMaterial({ color: 0x050607, emissive: 0xffffff, emissiveMap: screenTex, emissiveIntensity: 0.9, roughness: 0.06, metalness: 0 }));
    screen.position.set(0, 0.36, 0.0405); head.add(screen);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: 0x5cff9c })); led.position.set(0.56, -0.02, 0.04); head.add(led);
    return { g: shadowy(g), sc, screenTex };
  }
  function makePrinter() {
    // an 80 mm thermal receipt printer, about 14 x 19 x 13 cm
    const g = new THREE.Group();
    const body = box(0.47, 0.34, 0.64, 0.06, abs, 4); body.position.y = 0.17; g.add(body);
    const lid = box(0.45, 0.07, 0.36, 0.03, absLight, 3); lid.position.set(0, 0.335, -0.1); g.add(lid);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.03), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 })); slot.position.set(0, 0.338, 0.1); g.add(slot);
    const bar = box(0.36, 0.022, 0.014, 0.004, steel); bar.position.set(0, 0.352, 0.122); g.add(bar);
    // serrated tear edge
    const teeth = new THREE.InstancedMesh(new THREE.ConeGeometry(0.006, 0.014, 4), steel, 22);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 22; i++) { m.makeRotationX(Math.PI / 2); m.setPosition(-0.165 + i * 0.0157, 0.36, 0.126); teeth.setMatrixAt(i, m); }
    g.add(teeth);
    const btn = box(0.06, 0.018, 0.04, 0.008, keyCap); btn.position.set(0.15, 0.345, 0.2); g.add(btn);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), new THREE.MeshBasicMaterial({ color: 0x41e07a })); led.position.set(0.15, 0.25, 0.322); g.add(led);
    return shadowy(g);
  }
  function makeCardReader() {
    const g = new THREE.Group();
    const body = box(0.24, 0.06, 0.48, 0.03, abs, 3); body.position.y = 0.03; g.add(body);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.12), new THREE.MeshStandardMaterial({ color: 0x0a1018, emissive: 0x3a6fd8, emissiveIntensity: 0.25, roughness: 0.1 }));
    scr.rotation.x = -Math.PI / 2; scr.position.set(0, 0.061, -0.12); g.add(scr);
    const keys = new THREE.InstancedMesh(new RoundedBoxGeometry(0.045, 0.012, 0.035, 2, 0.006), keyCap, 12);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 12; i++) { m.makeTranslation(-0.06 + (i % 3) * 0.06, 0.064, 0.0 + Math.floor(i / 3) * 0.05); keys.setMatrixAt(i, m); }
    g.add(keys);
    return shadowy(g);
  }

  const counter = makeCounter(); scene.add(counter);
  const main = makeTerminal(); main.g.position.set(-0.8, 0, -0.3); main.g.rotation.y = 0.05; scene.add(main.g);
  const printer = makePrinter(); printer.position.set(0.45, 0, 0.0); printer.rotation.y = 0; scene.add(printer);
  const reader = makeCardReader(); reader.position.set(1.05, 0, 0.08); reader.rotation.y = 0; scene.add(reader);
  // a product waiting to be bagged
  const cartonC = document.createElement('canvas'); cartonC.width = 512; cartonC.height = 384; drawCarton(cartonC.getContext('2d'), 'Tea 400 g', 2);
  const teaBox = box(0.34, 0.5, 0.22, 0.012, new THREE.MeshStandardMaterial({ map: texture(cartonC, maxAniso), roughness: 0.85 }));
  teaBox.position.set(1.62, 0.25, -0.3); teaBox.rotation.y = 0; scene.add(shadowy(teaBox));

  // ---------- the receipt ----------
  const rc = document.createElement('canvas'); rc.width = RW; rc.height = RH;
  const rctx = rc.getContext('2d');
  const receiptTex = texture(rc, maxAniso);
  const N = 180;
  const rGeo = new THREE.BufferGeometry();
  const rPos = new Float32Array((N + 1) * 2 * 3), rUv = new Float32Array((N + 1) * 2 * 2), idx = [];
  for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  rGeo.setIndex(idx);
  rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  rGeo.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
  const receiptFront = new THREE.Mesh(rGeo, new THREE.MeshStandardMaterial({ map: receiptTex, roughness: 0.82, side: THREE.FrontSide }));
  const receiptBack = new THREE.Mesh(rGeo, new THREE.MeshStandardMaterial({ color: 0xe6e6e1, roughness: 0.9, side: THREE.BackSide }));
  const receipt = new THREE.Group(); receipt.add(receiptFront, receiptBack);
  receiptFront.castShadow = true; receiptBack.castShadow = true; receiptFront.receiveShadow = true;
  const slotPos = new THREE.Vector3(0, 0.355, 0.11);
  receipt.position.copy(slotPos); printer.add(receipt);
  // Paper path in printer space: up out of the slot, rolling forward over its own curl,
  // down the front of the printer, then lying flat on the counter.
  const path = [];
  {
    let y = 0, z = 0; const ds = RL / N, groundY = -slotPos.y + 0.004;
    for (let i = 0; i <= N; i++) {
      const s = i * ds;
      let th = Math.PI * (0.9 * smooth(0.0, 0.5, s) + 0.1 * smooth(0.5, 0.8, s));
      if (y <= groundY) { y = groundY; th = Math.PI / 2 + 0.02; }
      path.push([y, z, th]);
      y += Math.cos(th) * ds; z += Math.sin(th) * ds;
      if (y < groundY) y = groundY;
    }
  }
  const HW = PW / 2;
  function shapeReceipt(p, t, flutter) {
    for (let i = 0; i <= N; i++) {
      const si = Math.min(i * RL / N, p), j = clamp(Math.round(si / RL * N), 0, N);
      const [y, z] = path[j];
      // the free end bows a little across its width, as real paper does
      const lift = flutter * Math.sin(t * 2.1 + si * 5) * 0.004 * si;
      for (let k = 0; k < 2; k++) {
        const o = (i * 2 + k) * 3;
        rPos[o] = k ? HW : -HW; rPos[o + 1] = y + lift; rPos[o + 2] = z + (k ? 0.002 : -0.002) * si;
        const u = (i * 2 + k) * 2; rUv[u] = 1 - k; rUv[u + 1] = 1 - (p - si) / RL;
      }
    }
    rGeo.attributes.position.needsUpdate = true; rGeo.attributes.uv.needsUpdate = true;
    rGeo.computeVertexNormals(); rGeo.computeBoundingSphere();
  }

  // ---------- stock shelf against the wall ----------
  const S = new THREE.Group(); S.position.set(-3.7, 0, -4.0); scene.add(S);
  const levels = [FLOOR + 0.35, FLOOR + 1.65, FLOOR + 2.95, FLOOR + 4.25];
  for (const x of [-1.25, 1.25]) for (const z of [-0.32, 0.32]) { const up = new THREE.Mesh(new THREE.BoxGeometry(0.08, 5.0, 0.08), powder); up.position.set(x, FLOOR + 2.5, z); S.add(up); }
  for (const ly of levels) {
    const board = box(2.62, 0.05, 0.78, 0.01, powder); board.position.set(0, ly, 0); S.add(board);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.12, 0.02), powder); lip.position.set(0, ly - 0.02, 0.4); S.add(lip);
  }
  const brands = ['Miniket rice', 'Soybean oil', 'Red lentils', 'Atta flour', 'Sugar 1 kg', 'Lux soap'];
  const cartonMats = brands.map((n, i) => { const c = document.createElement('canvas'); c.width = 512; c.height = 384; drawCarton(c.getContext('2d'), n, i); return new THREE.MeshStandardMaterial({ map: texture(c, maxAniso), roughness: 0.88 }); });
  const plainCard = new THREE.MeshStandardMaterial({ color: 0xa97f51, roughness: 0.92 });
  let picked = null, pickedHome = null;
  levels.forEach((ly, li) => {
    for (let c = 0; c < 4; c++) {
      const w = 0.54, h = li === 3 ? 0.5 : 0.58;
      const mat = cartonMats[(li * 4 + c) % cartonMats.length];
      const b = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.62, 2, 0.012), [plainCard, plainCard, plainCard, plainCard, mat, plainCard]);
      b.position.set(-0.9 + c * 0.6, ly + 0.025 + h / 2, 0.02);
      
      S.add(shadowy(b));
      if (li === 2 && c === 2) { picked = b; pickedHome = b.position.clone(); b.material = [plainCard, plainCard, plainCard, plainCard, cartonMats[0], plainCard]; }
    }
  });
  const tagC = document.createElement('canvas'); tagC.width = 512; tagC.height = 128;
  const tagTex = texture(tagC, maxAniso);
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), new THREE.MeshStandardMaterial({ map: tagTex, roughness: 0.7 }));
  tag.position.set(0.3, levels[2] - 0.02, 0.415); S.add(tag);
  let tagCount = -1;
  const setTag = (n) => { if (n === tagCount) return; tagCount = n; drawShelfTag(tagC.getContext('2d'), n); tagTex.needsUpdate = true; };

  // ---------- back-office desk with the ledger ----------
  const B = new THREE.Group(); B.position.set(4.5, 0, -1.6); B.rotation.y = -0.25; scene.add(B);
  { const top = box(3.0, 0.1, 1.7, 0.03, oakDesk, 3); top.position.y = -0.05; B.add(top);
    for (const x of [-1.38, 1.38]) for (const z of [-0.72, 0.72]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, -FLOOR - 0.1, 0.08), satin); leg.position.set(x, (FLOOR - 0.1) / 2, z); B.add(leg); }
    shadowy(B); }
  const lc = document.createElement('canvas'); lc.width = 1024; lc.height = 1400;
  const pc = document.createElement('canvas'); pc.width = 1024; pc.height = 1400;
  const leftTex = texture(lc, maxAniso), pageTex = texture(pc, maxAniso);
  const book = new THREE.Group(); book.position.set(-0.1, 0, 0.05); book.rotation.y = 0.08; B.add(book);
  function pageBlock(side, faceTex) {
    // a stack of pages that rises toward the spine, like an open bound book
    const g = new THREE.Group();
    const cover = box(0.98, 0.025, 1.42, 0.01, leather); cover.position.set(side * 0.49, 0.0125, 0); g.add(cover);
    const geo = new THREE.PlaneGeometry(0.92, 1.34, 24, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), u = (x + 0.46) / 0.92;           // 0 at outer edge, 1 at spine (for side = -1)
      const toSpine = side < 0 ? u : 1 - u;
      pos.setZ(i, 0.05 + 0.05 * Math.pow(toSpine, 3) - 0.035 * Math.pow(1 - toSpine, 2));
    }
    geo.computeVertexNormals();
    const face = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.92 }));
    face.rotation.x = -Math.PI / 2; face.position.set(side * 0.48, 0, 0); g.add(face);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 1.34), paper); edge.position.set(side * 0.48, 0.035, 0); g.add(edge);
    return shadowy(g);
  }
  book.add(pageBlock(-1, leftTex), pageBlock(1, pageTex));
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.5), new THREE.MeshStandardMaterial({ color: 0x8a1f24, roughness: 0.6 }));
  ribbon.position.set(0.02, 0.11, 0.85); book.add(ribbon);
  const pen = new THREE.Group();
  { const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 16), new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.25, metalness: 0.3 })); barrel.rotation.z = Math.PI / 2; pen.add(barrel);
    const clip = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.1, 16), steel); clip.rotation.z = Math.PI / 2; clip.position.x = 0.2; pen.add(clip); }
  pen.position.set(1.1, 0.02, 0.2); pen.rotation.y = 0.6; B.add(shadowy(pen));
  // the receipt from the counter, put down on the left page
  const flat = new THREE.Mesh(new THREE.PlaneGeometry(PW, RL), new THREE.MeshStandardMaterial({ map: receiptTex, roughness: 0.85 }));
  flat.rotation.set(-Math.PI / 2, 0, 0.22); flat.castShadow = true; book.add(flat);

  // ---------- two more branches, each its own shop front ----------
  const branchSigns = [];
  function shopSign(name) { const c = document.createElement('canvas'); c.width = 1024; c.height = 256; drawSign(c.getContext('2d'), name); return new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshStandardMaterial({ map: texture(c, maxAniso), emissive: 0xffffff, emissiveMap: texture(c, maxAniso), emissiveIntensity: 0.35, roughness: 0.5 })); }
  const mainSign = shopSign('Gulshan'); mainSign.position.set(-0.5, 3.2, -4.55); scene.add(mainSign); branchSigns.push(mainSign);
  const pools = [];
  const poolTex = lightPool();
  const extra = [];
  for (const [name, x, z, ry] of [['Mirpur', 13, 0, 0], ['Chattogram', 24, 0, 0]]) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    g.add(makeCounter());
    const t = makeTerminal(); t.g.position.set(-0.8, 0, -0.3); t.g.rotation.y = 0.05; g.add(t.g);
    const pr = makePrinter(); pr.position.set(0.45, 0, 0); g.add(pr);
    const rd = makeCardReader(); rd.position.set(1.05, 0, 0.08); g.add(rd);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(8, 6.4), plaster); w.position.set(0, FLOOR + 3.2, -4.6); w.receiveShadow = true; g.add(w);
    const sign = shopSign(name); sign.position.set(0, 3.2, -4.55); g.add(sign); branchSigns.push(sign);
    extra.push({ g, t });
  }
  // each shop stands on its own polished floor bay, all three on one line
  const bayMat = new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.32, metalness: 0.05 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x8d97a3, metalness: 0.6, roughness: 0.35 });
  for (const [x, w] of [[0.5, 12.8], [13, 8.6], [24, 8.6]]) {
    const bay = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 6.6), bayMat); bay.position.set(x, FLOOR + 0.02, -1.3); bay.receiveShadow = true; scene.add(bay);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.04), edgeMat); edge.position.set(x, FLOOR + 0.025, 2.0); scene.add(edge);
  }
  for (const [x, z] of [[0, 0.2], [13, 0.2], [24, 0.2]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    p.rotation.x = -Math.PI / 2; p.position.set(x, FLOOR + 0.01, z); scene.add(p); pools.push(p);
  }
  // data lines from each till to the one ledger, drawn as faint light in the air
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x8fb0ff, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0xd6e4ff, transparent: true, opacity: 0, toneMapped: false });
  const pulses = [];
  scene.updateMatrixWorld(true);
  const ledgerTop = book.localToWorld(new THREE.Vector3(0, 0.3, 0));
  for (const src of [main.g, ...extra.map((e) => e.t.g)]) {
    const a = src.localToWorld(new THREE.Vector3(0, 1.3, -0.3));
    const mid = a.clone().lerp(ledgerTop, 0.5); mid.y += 3.2;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, ledgerTop);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.012, 6), lineMat));
    for (let k = 0; k < 3; k++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), pulseMat); p.userData = { curve, off: k / 3 }; scene.add(p); pulses.push(p); }
  }

  // ---------- painting the canvases ----------
  let bi = 0, rowsShown = -1;
  function loadBasket(i, state) {
    drawReceipt(rctx, BASKETS[i]); receiptTex.needsUpdate = true;
    drawScreen(main.sc.getContext('2d'), BASKETS[i], state); main.screenTex.needsUpdate = true;
  }
  function paintPages(rows) {
    if (rows === rowsShown) return; rowsShown = rows;
    drawPage(pc.getContext('2d'), BASKETS[0], rows, false); pageTex.needsUpdate = true;
  }
  function paintAll() {
    loadBasket(bi, 'paid');
    extra.forEach((e, i) => { drawScreen(e.t.sc.getContext('2d'), BASKETS[(i + 1) % BASKETS.length], 'waiting'); e.t.screenTex.needsUpdate = true; });
    drawPage(lc.getContext('2d'), BASKETS[0], 0, true); leftTex.needsUpdate = true;
    rowsShown = -1; paintPages(0);
    tagCount = -1; setTag(24);
  }
  paintAll();
  document.fonts?.ready.then(() => paintAll());

  // ---------- camera path ----------
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const K = [
    { p: V(-1.6, 1.25, 4.2), l: V(-0.2, 0.1, 0.1) },      // hero: the counter
    { p: V(1.65, 0.95, 1.95), l: V(0.45, 0.22, 0.35) },    // close on the printer
    { p: V(-2.0, 1.2, -0.3), l: V(-3.4, 0.25, -3.9) },     // the shelf
    { p: V(3.3, 2.2, 0.6), l: V(4.4, 0.0, -1.55) },        // the ledger
    { p: V(-12, 13, 19), l: V(14, -3.2, -3) },            // every branch, one row
  ];
  const camPos = K[0].p.clone(), camLook = K[0].l.clone(), tp = new THREE.Vector3(), tl = new THREE.Vector3();
  let anchors = [];
  function measure() {
    const y0 = scrollY;
    anchors = [innerHeight / 2, ...steps.map((s) => { const r = s.getBoundingClientRect(); return r.top + y0 + r.height / 2; })];
  }
  function progress() {
    if (!anchors.length) return 0;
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
    if (w >= 760) camera.setViewOffset(w, h, -w * k, 0, w, h); else camera.setViewOffset(w, h, 0, h * 0.22, w, h);
    camera.updateProjectionMatrix();
  }
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 760 ? 52 : 34;
    if (w < 760) { K[0].p.set(-0.6, 1.5, 4.6); K[0].l.set(0.3, 0.1, 0.1); K[1].p.set(1.3, 1.1, 2.3); }
    lastOff = -1; applyOffset(progress());
    camera.updateProjectionMatrix();
    measure();
  }
  resize();
  addEventListener('resize', resize);
  new ResizeObserver(measure).observe(document.body);

  // ---------- pointer: the camera leans a little, as if you shifted your weight ----------
  let px = 0, py = 0, lx = 0, ly = 0;
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; } }, { passive: true });

  // ---------- receipt life: feed, rest, tear off, next customer ----------
  // phases: 'wait' (screen shows the next total), 'feed', 'rest', 'tear'
  let phase = 'feed', phaseT = 0, printed = 0;
  const tearFrom = new THREE.Vector3();
  function stepReceipt(dt, q, t) {
    if (q >= 0.55 || reduce) {
      // further down the page the first receipt stays fully printed on the printer
      if (bi !== 0 || phase !== 'rest') { bi = 0; loadBasket(0, 'paid'); }
      phase = 'rest'; printed = RL; receipt.position.copy(slotPos); receipt.rotation.set(0, 0, 0);
      return;
    }
    phaseT += dt;
    if (phase === 'wait') {
      if (phaseT > 1.1) { loadBasket(bi, 'paid'); phase = 'feed'; phaseT = 0; }
    } else if (phase === 'feed') {
      // thermal printers feed fast and line by line: speed with a slight stutter
      const v = 0.42 * (0.75 + 0.25 * Math.abs(Math.sin(phaseT * 38)));
      printed = Math.min(RL, printed + dt * v);
      if (printed >= RL) { phase = 'rest'; phaseT = 0; onSale?.(BASKETS[bi]); }
    } else if (phase === 'rest') {
      if (phaseT > 2.4) { phase = 'tear'; phaseT = 0; tearFrom.copy(receipt.position); }
    } else if (phase === 'tear') {
      // torn against the serrated edge and pulled away toward the customer
      const k = easeIn(clamp(phaseT / 0.7));
      receipt.position.set(tearFrom.x + k * 0.2, tearFrom.y + k * 1.2, tearFrom.z + k * 2.6);
      receipt.rotation.set(-k * 0.9, k * 0.3, 0);
      if (phaseT > 0.75) {
        receipt.position.copy(slotPos); receipt.rotation.set(0, 0, 0);
        printed = 0; bi = (bi + 1) % BASKETS.length; loadBasket(bi, 'waiting');
        phase = 'wait'; phaseT = 0;
      }
    }
  }

  // ---------- loop ----------
  let last = performance.now(), running = false, visible = true, slow = 0, t = 0, shadowSize = 0;
  const lean = new THREE.Vector3();
  function frame(now) {
    running = false;
    if (!visible || document.hidden) return;
    const dt = clamp((now - last) / 1000, 0, 0.05); last = now; t += dt;
    const q = progress();

    stepReceipt(dt, q, t);
    shapeReceipt(Math.max(printed, 0.0001), t, phase === 'rest' && !reduce ? 1 : 0);

    // shelf: the box slides off the shelf and is carried off toward the counter
    const s1 = smooth(1.35, 1.7, q), s1b = smooth(1.6, 2.1, q);
    picked.position.set(pickedHome.x + s1b * 2.6, pickedHome.y + s1 * 0.04 + s1b * 0.5, pickedHome.z + s1 * 0.55 + s1b * 2.2);
    picked.rotation.set(0, s1b * 0.5, s1 * 0.02);
    picked.visible = s1b < 0.98;
    setTag(q > 1.75 ? 23 : 24);

    // ledger: the receipt is laid on the left page and the entry writes itself
    const s2 = smooth(2.15, 2.6, q);
    flat.position.set(-0.48, 0.12 + (1 - s2) * 1.6, 0.05 + (1 - s2) * 0.8);
    flat.visible = s2 > 0.01;
    paintPages(Math.floor(clamp((q - 2.45) / 0.5) * 6));

    // branches: the lights come up in each shop and the data lines to the ledger
    const s3 = smooth(3.1, 3.7, q);
    lineMat.opacity = s3 * 0.6; pulseMat.opacity = s3 * 0.95;
    for (const p of pulses) { const u = (t * 0.25 + p.userData.off) % 1; p.position.copy(p.userData.curve.getPoint(u)); }
    for (const p of pools) p.material.opacity = 0.35 + s3 * 0.65;
    const s4 = smooth(2.9, 3.8, q);
    scene.fog.near = 7 + s4 * 16; scene.fog.far = 18 + s4 * 34;

    // camera, eased like a person walking the shop, plus a small lean toward the pointer
    applyOffset(q);
    target(q);
    const k = reduce ? 1 : 1 - Math.exp(-dt * 3);
    camPos.lerp(tp, k); camLook.lerp(tl, k);
    const hero = 1 - smooth(0, 0.8, q);
    lx += ((reduce ? 0 : px) - lx) * 0.05; ly += ((reduce ? 0 : py) - ly) * 0.05;
    lean.set(lx * 0.5 * hero, -ly * 0.25 * hero, 0);
    camera.position.copy(camPos).add(lean); camera.lookAt(camLook);

    // the shadow box follows what you are looking at, wider when the camera pulls back
    const size = 3.5 + s4 * 12;
    if (Math.abs(size - shadowSize) > 0.05) {
      shadowSize = size; const c = key.shadow.camera;
      c.left = -size; c.right = size; c.top = size; c.bottom = -size; c.updateProjectionMatrix();
    }
    key.target.position.copy(camLook);
    key.position.copy(camLook).add(new THREE.Vector3(-4.5, 8, 5.5));

    renderer.render(scene, camera);

    if (dt > 0.024) { if (++slow > 50 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); resize(); slow = 0; } } else slow = Math.max(0, slow - 1);
    if (!reduce) request();
  }
  function request() { if (!running && visible) { running = true; requestAnimationFrame(frame); } }
  const storyOn = () => story.getBoundingClientRect().bottom > 0;
  function check() { const v = storyOn(); if (v !== visible) { visible = v; canvas.style.visibility = v ? 'visible' : 'hidden'; } if (visible) { last = performance.now(); request(); } }
  addEventListener('scroll', check, { passive: true });
  document.addEventListener('visibilitychange', check);
  if (reduce) { addEventListener('scroll', () => request(), { passive: true }); onSale?.(BASKETS[0]); setTimeout(request, 600); }
  check();
  return { renderer };
}
