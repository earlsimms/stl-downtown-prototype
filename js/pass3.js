// Polish pass 3: PBR environment, photographic ground, procedural facade texture sets, sculpted cars.
import * as THREE from 'three';

// ---------------- helpers ----------------
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function texOf(c, srgb, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}
function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// add per-pixel grain to a canvas (amount in 0-255), optional monochrome
function grain(g, w, h, amount, rnd) {
  const img = g.getImageData(0, 0, w, h); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
}
function blotches(g, w, h, n, color, rmin, rmax, rnd) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rmin + rnd() * (rmax - rmin);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

// ---------------- environment (PMREM) ----------------
const ENV_MODES = {
  day:    { top: '#4f86c9', mid: '#a9c6e6', hor: '#f3d6b0', sun: 'rgba(255,236,200,0.95)', sunY: 0.30, city: ['#7d8088', '#a9a69f', '#6f7f90', '#8f8a84', '#8a6a58'], win: 0.0, ground: '#55565a', intensity: 1.0 },
  sunset: { top: '#3b3f78', mid: '#c77a8a', hor: '#ffb070', sun: 'rgba(255,190,120,1)', sunY: 0.44, city: ['#5a3a36', '#7a5a4c', '#45506a', '#6a5448'], win: 0.25, ground: '#3e3432', intensity: 0.85 },
  night:  { top: '#050814', mid: '#0f1830', hor: '#2a3354', sun: 'rgba(170,190,255,0.5)', sunY: 0.22, city: ['#151821', '#1b1f2a', '#10141d', '#20232c'], win: 1.0, ground: '#121318', intensity: 0.5 },
};
const envCache = {};
export function envCanvas(mode) {
  const m = ENV_MODES[mode] || ENV_MODES.day;
  const W = 1024, H = 512;
  const [c, g] = canvas(W, H);
  const rnd = mulberry(7 + mode.length);
  const sky = g.createLinearGradient(0, 0, 0, H / 2);
  sky.addColorStop(0, m.top); sky.addColorStop(0.6, m.mid); sky.addColorStop(1, m.hor);
  g.fillStyle = sky; g.fillRect(0, 0, W, H / 2 + 2);
  // sun glow (west = left quarter of the equirect)
  const sx = W * 0.25, sy = H * m.sunY;
  const sg = g.createRadialGradient(sx, sy, 0, sx, sy, 140);
  sg.addColorStop(0, m.sun); sg.addColorStop(0.15, m.sun.replace(/[\d.]+\)$/, '0.6)')); sg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sg; g.fillRect(sx - 140, sy - 140, 280, 280);
  // soft clouds for day/sunset
  if (mode !== 'night') blotches(g, W, H * 0.35, 26, 'rgba(255,255,255,0.18)', 30, 90, rnd);
  // ground
  const gg = g.createLinearGradient(0, H / 2, 0, H);
  gg.addColorStop(0, m.ground); gg.addColorStop(1, '#1b1a19');
  g.fillStyle = gg; g.fillRect(0, H / 2, W, H / 2);
  // urban skyline band around the horizon (gives cars & glass something to reflect)
  let x = 0;
  while (x < W) {
    const bw = 18 + rnd() * 46, bh = 14 + rnd() * rnd() * 90;
    g.fillStyle = m.city[Math.floor(rnd() * m.city.length)];
    g.fillRect(x, H / 2 - bh, bw, bh + 4);
    // windows
    for (let wy = H / 2 - bh + 4; wy < H / 2 - 3; wy += 5) for (let wx = x + 3; wx < x + bw - 3; wx += 5) {
      const lit = rnd() < m.win * 0.55;
      g.fillStyle = lit ? 'rgba(255,214,150,0.95)' : (mode === 'day' ? 'rgba(40,55,75,0.35)' : 'rgba(0,0,0,0.25)');
      g.fillRect(wx, wy, 2, 2);
    }
    x += bw + rnd() * 6;
  }
  // street-level bounce glow at night
  if (mode !== 'day') { const bg = g.createLinearGradient(0, H / 2, 0, H / 2 + 40); bg.addColorStop(0, mode === 'night' ? 'rgba(255,180,90,0.35)' : 'rgba(255,150,90,0.2)'); bg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = bg; g.fillRect(0, H / 2, W, 40); }
  return c;
}
export function envFor(renderer, mode) {
  if (envCache[mode]) return envCache[mode];
  const t = new THREE.CanvasTexture(envCanvas(mode));
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromEquirectangular(t);
  pm.dispose(); t.dispose();
  envCache[mode] = rt.texture;
  return rt.texture;
}
export function envIntensity(mode) { return (ENV_MODES[mode] || ENV_MODES.day).intensity; }

// ---------------- ground materials ----------------
export function planarUV(geo, metersPerTile) {
  const p = geo.attributes.position; const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / metersPerTile; uv[i * 2 + 1] = p.getZ(i) / metersPerTile; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
export function groundMaterials() {
  const N = 512, rnd = mulberry(42);
  // asphalt
  const [a, ag] = canvas(N); const [ab, abg] = canvas(N); const [ar, arg] = canvas(N);
  ag.fillStyle = '#3b3c40'; ag.fillRect(0, 0, N, N);
  blotches(ag, N, N, 40, 'rgba(20,20,22,0.25)', 20, 70, rnd);      // oil / patching
  blotches(ag, N, N, 30, 'rgba(120,118,112,0.12)', 15, 60, rnd);   // worn lighter areas
  grain(ag, N, N, 22, rnd);
  for (let i = 0; i < 1400; i++) { const v = 85 + rnd() * 45; ag.fillStyle = 'rgb(' + v + ',' + (v - 3) + ',' + (v - 8) + ')'; ag.fillRect(rnd() * N, rnd() * N, 1 + rnd() * 1.5, 1 + rnd() * 1.5); } // aggregate
  ag.strokeStyle = 'rgba(15,15,15,0.55)'; ag.lineWidth = 1;
  for (let i = 0; i < 7; i++) { let x = rnd() * N, y = rnd() * N; ag.beginPath(); ag.moveTo(x, y); for (let k = 0; k < 12; k++) { x += (rnd() - 0.5) * 22; y += (rnd() - 0.3) * 18; ag.lineTo(x, y); } ag.stroke(); }
  abg.drawImage(a, 0, 0); { const img = abg.getImageData(0, 0, N, N); const d = img.data; for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; const v = Math.min(255, l * 2.2); d[i] = d[i + 1] = d[i + 2] = v; } abg.putImageData(img, 0, 0); }
  arg.fillStyle = 'rgb(225,225,225)'; arg.fillRect(0, 0, N, N); blotches(arg, N, N, 30, 'rgba(120,120,120,0.35)', 20, 60, rnd); grain(arg, N, N, 30, rnd);
  const asphalt = new THREE.MeshStandardMaterial({ map: texOf(a, true), bumpMap: texOf(ab, false), bumpScale: 1.2, roughnessMap: texOf(ar, false), roughness: 1, metalness: 0, side: THREE.DoubleSide });
  // sidewalk concrete slabs (6 m tile = 4 x 4 slabs of 1.5 m)
  const [s, sg] = canvas(N); const [sb, sbg] = canvas(N); const [sr, srg] = canvas(N);
  sbg.fillStyle = '#c8c8c8'; sbg.fillRect(0, 0, N, N);
  srg.fillStyle = 'rgb(215,215,215)'; srg.fillRect(0, 0, N, N);
  const cell = N / 4;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = 168 + rnd() * 22;
    sg.fillStyle = 'rgb(' + v + ',' + (v - 5) + ',' + (v - 13) + ')'; sg.fillRect(x * cell, y * cell, cell, cell);
    if (rnd() < 0.35) { sg.fillStyle = 'rgba(90,80,70,0.07)'; sg.fillRect(x * cell, y * cell, cell, cell); }
  }
  blotches(sg, N, N, 25, 'rgba(80,72,60,0.10)', 10, 50, rnd);
  grain(sg, N, N, 14, rnd); grain(sbg, N, N, 40, rnd);
  for (let k = 0; k <= 4; k++) {
    for (const [ctx, col, w] of [[sg, 'rgba(70,64,58,0.75)', 3], [sbg, '#202020', 4], [srg, 'rgb(250,250,250)', 4]]) { ctx.fillStyle = col; ctx.fillRect(k * cell - w / 2, 0, w, N); ctx.fillRect(0, k * cell - w / 2, N, w); }
  }
  const sidewalk = new THREE.MeshStandardMaterial({ map: texOf(s, true), bumpMap: texOf(sb, false), bumpScale: 1.0, roughnessMap: texOf(sr, false), roughness: 1, side: THREE.DoubleSide });
  return { asphalt, sidewalk };
}

// ---------------- facade texture sets ----------------
// Each tile is 12 m wide x 14 m tall (4 bays x 4 floors of 3.5 m). 512 px.
export const TILE_W = 12, TILE_H = 14;
function newSet() {
  const N = 512;
  const [a, ag] = canvas(N), [b, bg] = canvas(N), [r, rg] = canvas(N), [e, eg] = canvas(N), [m, mg] = canvas(N);
  eg.fillStyle = '#000'; eg.fillRect(0, 0, N, N);
  mg.fillStyle = '#000'; mg.fillRect(0, 0, N, N);
  return { N, a, ag, b, bg, r, rg, e, eg, m, mg };
}
function grey(v) { v = Math.max(0, Math.min(255, Math.round(v))); return 'rgb(' + v + ',' + v + ',' + v + ')'; }
// window with frame, interior depth and blinds; writes all maps
function drawWindow(S, x, y, w, h, o, rnd) {
  const { ag, bg, rg, eg, mg } = S;
  const fr = o.frame || '#2a2622', fw = o.fw || 3;
  // reveal shadow (deep window)
  ag.fillStyle = 'rgba(0,0,0,0.45)'; ag.fillRect(x - 3, y - 3, w + 6, h + 6);
  ag.fillStyle = fr; ag.fillRect(x, y, w, h);
  const ix = x + fw, iy = y + fw, iw = w - fw * 2, ih = h - fw * 2;
  const tint = 0.75 + rnd() * 0.5;
  const gl = ag.createLinearGradient(0, iy, 0, iy + ih);
  gl.addColorStop(0, 'rgb(' + Math.round(70 * tint) + ',' + Math.round(88 * tint) + ',' + Math.round(108 * tint) + ')');
  gl.addColorStop(0.55, 'rgb(' + Math.round(28 * tint) + ',' + Math.round(34 * tint) + ',' + Math.round(44 * tint) + ')');
  gl.addColorStop(1, 'rgb(' + Math.round(40 * tint) + ',' + Math.round(42 * tint) + ',' + Math.round(46 * tint) + ')');
  ag.fillStyle = gl; ag.fillRect(ix, iy, iw, ih);
  // interior: blinds partially lowered
  const blind = rnd() < 0.6 ? rnd() * 0.7 : 0;
  if (blind > 0) { ag.fillStyle = 'rgba(205,198,182,0.55)'; ag.fillRect(ix, iy, iw, ih * blind); ag.fillStyle = 'rgba(90,80,70,0.35)'; for (let k = iy + 2; k < iy + ih * blind; k += 3) ag.fillRect(ix, k, iw, 1); }
  // mullions
  const mul = o.mullions || [1, 2];
  ag.fillStyle = fr;
  for (let k = 1; k < mul[0]; k++) ag.fillRect(ix + (iw * k) / mul[0] - 1, iy, 2, ih);
  for (let k = 1; k < mul[1]; k++) ag.fillRect(ix, iy + (ih * k) / mul[1] - 1, iw, 2);
  // sky reflection streak
  ag.fillStyle = 'rgba(255,255,255,0.10)'; ag.beginPath(); ag.moveTo(ix, iy + ih * 0.7); ag.lineTo(ix + iw * 0.5, iy); ag.lineTo(ix + iw * 0.75, iy); ag.lineTo(ix + iw * 0.15, iy + ih); ag.lineTo(ix, iy + ih); ag.fill();
  // bump: recessed
  bg.fillStyle = grey(40); bg.fillRect(x - 2, y - 2, w + 4, h + 4); bg.fillStyle = grey(10); bg.fillRect(ix, iy, iw, ih);
  // roughness: glass glossy, frames satin
  rg.fillStyle = grey(150); rg.fillRect(x, y, w, h); rg.fillStyle = grey(18); rg.fillRect(ix, iy, iw, ih);
  mg.fillStyle = grey(o.glassMetal || 60); mg.fillRect(ix, iy, iw, ih);
  // night emissive
  if (rnd() < (o.lit || 0.42)) {
    const warm = rnd() < 0.8;
    const eg2 = eg.createLinearGradient(0, iy, 0, iy + ih);
    eg2.addColorStop(0, warm ? '#ffd9a0' : '#cfe3ff'); eg2.addColorStop(1, warm ? '#b0702c' : '#6f8fb8');
    eg.fillStyle = eg2; eg.fillRect(ix, iy, iw, ih);
    if (blind > 0) { eg.fillStyle = 'rgba(255,220,160,0.55)'; eg.fillRect(ix, iy, iw, ih * blind); }
    eg.fillStyle = '#000';
    for (let k = 1; k < mul[0]; k++) eg.fillRect(ix + (iw * k) / mul[0] - 1, iy, 2, ih);
    for (let k = 1; k < mul[1]; k++) eg.fillRect(ix, iy + (ih * k) / mul[1] - 1, iw, 2);
  }
}
function brickField(S, palette, rnd, bw = 12, bh = 5, mortar = '#b8ab98') {
  const { N, ag, bg, rg } = S;
  ag.fillStyle = mortar; ag.fillRect(0, 0, N, N);
  bg.fillStyle = grey(70); bg.fillRect(0, 0, N, N);
  rg.fillStyle = grey(245); rg.fillRect(0, 0, N, N);
  for (let y = 0, row = 0; y < N; y += bh, row++) {
    for (let x = (row % 2) * (bw / 2) - bw; x < N; x += bw) {
      const c = palette[Math.floor(rnd() * palette.length)];
      const v = 0.85 + rnd() * 0.3;
      ag.fillStyle = 'rgb(' + Math.round(c[0] * v) + ',' + Math.round(c[1] * v) + ',' + Math.round(c[2] * v) + ')';
      ag.fillRect(x + 1, y + 1, bw - 1, bh - 1);
      bg.fillStyle = grey(180 + rnd() * 50); bg.fillRect(x + 1, y + 1, bw - 1, bh - 1);
      rg.fillStyle = grey(215 + rnd() * 30); rg.fillRect(x + 1, y + 1, bw - 1, bh - 1);
    }
  }
}
function finish(S, rnd, weather = 0.12) {
  // soot / weathering streaks + grain
  const { N, ag } = S;
  for (let i = 0; i < 40; i++) { const x = rnd() * N, y = rnd() * N, h = 20 + rnd() * 80; const gr = ag.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(30,25,20,' + weather + ')'); gr.addColorStop(1, 'rgba(30,25,20,0)'); ag.fillStyle = gr; ag.fillRect(x, y, 3 + rnd() * 8, h); }
  grain(ag, N, N, 14, rnd);
}
const BAY = 128, FLOOR = 128; // px
function styleBrick(rnd) {
  const S = newSet();
  brickField(S, [[150, 66, 46], [132, 56, 40], [164, 78, 54], [118, 50, 38], [170, 88, 62]], rnd);
  for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
    const x = b * BAY + 36, y = f * FLOOR + 28, w = 56, h = 80;
    // stone lintel & sill
    S.ag.fillStyle = '#d9cfbb'; S.ag.fillRect(x - 6, y - 12, w + 12, 9); S.ag.fillRect(x - 5, y + h + 3, w + 10, 7);
    S.bg.fillStyle = grey(235); S.bg.fillRect(x - 6, y - 12, w + 12, 9); S.bg.fillRect(x - 5, y + h + 3, w + 10, 7);
    S.rg.fillStyle = grey(200); S.rg.fillRect(x - 6, y - 12, w + 12, 9);
    drawWindow(S, x, y, w, h, { frame: '#e8e2d6', fw: 4, mullions: [1, 2] }, rnd);
  }
  // decorative corbel band under each 4th floor
  S.ag.fillStyle = 'rgba(70,30,20,0.55)'; S.ag.fillRect(0, 4, S.N, 6);
  finish(S, rnd, 0.14);
  return S;
}
function styleLimestone(rnd) {
  const S = newSet(); const { N, ag, bg, rg } = S;
  ag.fillStyle = '#d6c6a4'; ag.fillRect(0, 0, N, N); bg.fillStyle = grey(200); bg.fillRect(0, 0, N, N); rg.fillStyle = grey(205); rg.fillRect(0, 0, N, N);
  // ashlar coursing
  for (let y = 0; y < N; y += 26) { let x = -rnd() * 60; while (x < N) { const w = 60 + rnd() * 50; const v = 0.9 + rnd() * 0.14; ag.fillStyle = 'rgb(' + Math.round(216 * v) + ',' + Math.round(199 * v) + ',' + Math.round(166 * v) + ')'; ag.fillRect(x + 1, y + 1, w - 2, 24); bg.fillStyle = grey(210 + rnd() * 30); bg.fillRect(x + 1, y + 1, w - 2, 24); x += w; } ag.fillStyle = 'rgba(120,105,80,0.6)'; ag.fillRect(0, y, N, 1.5); bg.fillStyle = grey(110); bg.fillRect(0, y, N, 2); }
  // travertine pores
  for (let i = 0; i < 3000; i++) { ag.fillStyle = 'rgba(140,120,90,0.35)'; ag.fillRect(rnd() * N, rnd() * N, 1 + rnd() * 2, 1); }
  // pilasters between bays
  for (let b = 0; b <= 4; b++) { const x = b * BAY - 9; ag.fillStyle = '#e4d6b8'; ag.fillRect(x, 0, 18, N); ag.fillStyle = 'rgba(0,0,0,0.18)'; ag.fillRect(x + 16, 0, 3, N); ag.fillStyle = 'rgba(255,255,255,0.25)'; ag.fillRect(x, 0, 2, N); bg.fillStyle = grey(255); bg.fillRect(x, 0, 18, N); }
  for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
    const x = b * BAY + 34, y = f * FLOOR + 22, w = 60, h = 86;
    S.ag.fillStyle = 'rgba(60,45,30,0.55)'; S.ag.fillRect(x - 7, y - 7, w + 14, 7); S.ag.fillRect(x - 7, y - 7, 7, h + 14); // deep reveal shadow (sun from upper-left)
    S.ag.fillStyle = '#efe4cc'; S.ag.fillRect(x - 10, y + h + 4, w + 20, 8); // sill
    drawWindow(S, x, y, w, h, { frame: '#3a3a36', fw: 3, mullions: [2, 3] }, rnd);
  }
  finish(S, rnd, 0.08);
  return S;
}
function styleGlass(rnd) {
  const S = newSet(); const { N, ag, bg, rg, eg, mg } = S;
  const cols = 8, pw = N / cols;
  bg.fillStyle = grey(30); bg.fillRect(0, 0, N, N);
  for (let f = 0; f < 4; f++) {
    const y0 = f * FLOOR;
    const floorLit = rnd() < 0.55;
    for (let k = 0; k < cols; k++) {
      const x0 = k * pw;
      const t = 0.85 + rnd() * 0.3;
      // spandrel (opaque dark glass) bottom 30%
      ag.fillStyle = 'rgb(' + Math.round(34 * t) + ',' + Math.round(44 * t) + ',' + Math.round(56 * t) + ')'; ag.fillRect(x0, y0 + 90, pw, 38);
      rg.fillStyle = grey(40); rg.fillRect(x0, y0 + 90, pw, 38); mg.fillStyle = grey(200); mg.fillRect(x0, y0 + 90, pw, 38);
      // vision glass with interior hints
      const gl = ag.createLinearGradient(0, y0, 0, y0 + 90);
      gl.addColorStop(0, 'rgb(' + Math.round(95 * t) + ',' + Math.round(120 * t) + ',' + Math.round(145 * t) + ')');
      gl.addColorStop(1, 'rgb(' + Math.round(48 * t) + ',' + Math.round(62 * t) + ',' + Math.round(80 * t) + ')');
      ag.fillStyle = gl; ag.fillRect(x0, y0, pw, 90);
      ag.fillStyle = 'rgba(210,215,220,0.22)'; ag.fillRect(x0, y0 + 4, pw, 6); // ceiling
      const blind = rnd() < 0.5 ? rnd() * 0.8 : 0;
      if (blind) { ag.fillStyle = 'rgba(190,190,180,0.32)'; ag.fillRect(x0, y0, pw, 90 * blind); }
      if (rnd() < 0.3) { ag.fillStyle = 'rgba(20,20,20,0.35)'; ag.fillRect(x0 + 10 + rnd() * 30, y0 + 55, 14, 35); } // furniture silhouette
      rg.fillStyle = grey(10 + rnd() * 10); rg.fillRect(x0, y0, pw, 90);
      mg.fillStyle = grey(235); mg.fillRect(x0, y0, pw, 90);
      if (floorLit && rnd() < 0.8) { eg.fillStyle = rnd() < 0.85 ? '#ffe2b0' : '#d8e8ff'; eg.fillRect(x0, y0, pw, 90); eg.fillStyle = 'rgba(255,255,255,0.8)'; eg.fillRect(x0, y0 + 4, pw, 6); if (blind) { eg.fillStyle = 'rgba(120,90,50,0.6)'; eg.fillRect(x0, y0, pw, 90 * blind); } }
    }
  }
  // aluminum mullions & transoms
  for (const [ctx, col] of [[ag, '#b8c0c8'], [rg, grey(90)], [mg, grey(255)], [bg, grey(240)], [eg, '#000']]) {
    ctx.fillStyle = col;
    for (let k = 0; k <= cols; k++) ctx.fillRect(k * pw - 2, 0, 4, N);
    for (let f = 0; f <= 4; f++) { ctx.fillRect(0, f * FLOOR - 3, N, 6); ctx.fillRect(0, f * FLOOR + 89, N, 3); }
  }
  return S;
}
function styleConcrete(rnd) {
  const S = newSet(); const { N, ag, bg, rg, mg } = S;
  ag.fillStyle = '#b4afa5'; ag.fillRect(0, 0, N, N); bg.fillStyle = grey(200); bg.fillRect(0, 0, N, N); rg.fillStyle = grey(235); rg.fillRect(0, 0, N, N);
  blotches(ag, N, N, 60, 'rgba(90,85,75,0.12)', 10, 40, rnd);
  for (let f = 0; f < 4; f++) {
    const y = f * FLOOR + 44, h = 66;
    // continuous dark anodized window ribbon
    ag.fillStyle = '#1c2026'; ag.fillRect(0, y, N, h);
    // AO near seams
    let gr = ag.createLinearGradient(0, y - 12, 0, y); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)'); ag.fillStyle = gr; ag.fillRect(0, y - 12, N, 12);
    gr = ag.createLinearGradient(0, y + h, 0, y + h + 30); gr.addColorStop(0, 'rgba(40,35,30,0.35)'); gr.addColorStop(1, 'rgba(40,35,30,0)'); ag.fillStyle = gr; ag.fillRect(0, y + h, N, 30);
    bg.fillStyle = grey(20); bg.fillRect(0, y, N, h);
    for (let k = 0; k < 8; k++) drawWindow(S, k * 64 + 3, y + 3, 58, h - 6, { frame: '#2b3036', fw: 2, mullions: [1, 1], lit: 0.4, glassMetal: 120 }, rnd);
    // drip stains under ribbon
    for (let k = 0; k < 10; k++) { const x = rnd() * N; const g2 = ag.createLinearGradient(0, y + h, 0, y + h + 40); g2.addColorStop(0, 'rgba(50,45,40,0.25)'); g2.addColorStop(1, 'rgba(50,45,40,0)'); ag.fillStyle = g2; ag.fillRect(x, y + h, 2 + rnd() * 4, 40); }
  }
  // columns every bay
  for (let b = 0; b <= 4; b++) { ag.fillStyle = '#c2bdb2'; ag.fillRect(b * BAY - 6, 0, 12, N); ag.fillStyle = 'rgba(0,0,0,0.2)'; ag.fillRect(b * BAY + 5, 0, 2, N); bg.fillStyle = grey(250); bg.fillRect(b * BAY - 6, 0, 12, N); }
  finish(S, rnd, 0.1);
  return S;
}
function styleLoft(rnd) {
  const S = newSet();
  brickField(S, [[176, 92, 58], [160, 82, 50], [186, 104, 66], [150, 74, 48]], rnd, 12, 5, '#c9b9a2');
  // terracotta band each floor
  for (let f = 0; f < 4; f++) { S.ag.fillStyle = '#c98a5c'; S.ag.fillRect(0, f * FLOOR + 2, S.N, 8); S.ag.fillStyle = 'rgba(0,0,0,0.25)'; S.ag.fillRect(0, f * FLOOR + 10, S.N, 2); S.bg.fillStyle = grey(240); S.bg.fillRect(0, f * FLOOR + 2, S.N, 8); }
  // brick piers + tall gridded windows (2 per bay)
  for (let f = 0; f < 4; f++) for (let b = 0; b < 8; b++) {
    const x = b * 64 + 12, y = f * FLOOR + 18, w = 40, h = 100;
    S.ag.fillStyle = '#5a3020'; S.ag.fillRect(x - 3, y - 6, w + 6, 5); // soldier course
    drawWindow(S, x, y, w, h, { frame: b % 2 ? '#26342b' : '#2b2723', fw: 3, mullions: [3, 4] }, rnd);
  }
  finish(S, rnd, 0.16);
  return S;
}
function roofTexture(rnd) {
  const N = 512; const [a, ag] = canvas(N); const [b, bg] = canvas(N);
  ag.fillStyle = '#4b4a47'; ag.fillRect(0, 0, N, N);
  blotches(ag, N, N, 40, 'rgba(25,25,25,0.3)', 20, 80, rnd);
  for (let i = 0; i < 9000; i++) { const v = 90 + rnd() * 110; ag.fillStyle = 'rgb(' + v + ',' + (v - 4) + ',' + (v - 10) + ')'; ag.fillRect(rnd() * N, rnd() * N, 1.5, 1.5); }
  grain(ag, N, N, 30, rnd);
  bg.drawImage(a, 0, 0);
  ag.strokeStyle = 'rgba(20,20,20,0.5)'; ag.lineWidth = 2; for (let k = 0; k < N; k += 128) { ag.beginPath(); ag.moveTo(0, k); ag.lineTo(N, k); ag.stroke(); }
  return { map: texOf(a, true), bump: texOf(b, false) };
}
const STYLE_GEN = { brick: styleBrick, limestone: styleLimestone, glass: styleGlass, concrete: styleConcrete, loft: styleLoft };
export const STYLES = Object.keys(STYLE_GEN);
export function buildingMaterials() {
  const mats = {};
  let seed = 11;
  for (const k of STYLES) {
    const S = STYLE_GEN[k](mulberry(seed += 17));
    const glass = k === 'glass';
    const opts = {
      map: texOf(S.a, true), bumpMap: texOf(S.b, false), bumpScale: glass ? 0.6 : 2.2, roughnessMap: texOf(S.r, false), roughness: 1,
      emissiveMap: texOf(S.e, true), emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true,
      metalnessMap: texOf(S.m, false), metalness: glass ? 1.0 : 0.25, envMapIntensity: glass ? 1.35 : 0.6,
    };
    mats[k] = new THREE.MeshStandardMaterial(opts);
  }
  const roof = roofTexture(mulberry(99));
  mats.roof = new THREE.MeshStandardMaterial({ map: roof.map, bumpMap: roof.bump, bumpScale: 1.5, roughness: 0.97, metalness: 0 });
  mats.coping = new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.8, vertexColors: true });
  return mats;
}
// Assign façade UVs per triangle and split into wall and roof triangle sets.
export function facadeSplit(geo, uOff, vOff, tint, outWall, outRoof) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position.array;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    A.fromArray(p, i); B.fromArray(p, i + 3); C.fromArray(p, i + 6);
    E1.subVectors(B, A); E2.subVectors(C, A); N.crossVectors(E1, E2);
    if (N.lengthSq() < 1e-10) continue;
    N.normalize();
    const roof = Math.abs(N.y) > 0.6;
    const out = roof ? outRoof : outWall;
    const tx = -N.z, tz = N.x; const tl = Math.hypot(tx, tz) || 1;
    for (const V of [A, B, C]) {
      out.pos.push(V.x, V.y, V.z); out.nor.push(N.x, N.y, N.z);
      if (roof) out.uv.push(V.x / 8, V.z / 8);
      else out.uv.push((V.x * tx + V.z * tz) / tl / TILE_W + uOff, V.y / TILE_H + vOff);
      out.col.push(tint.r, tint.g, tint.b);
    }
  }
  if (g !== geo) g.dispose();
}
export function bufFrom(o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
  return g;
}

// ---------------- sculpted cars ----------------
const CARM = {};
function carMats() {
  if (CARM.ready) return CARM;
  CARM.glass = new THREE.MeshPhysicalMaterial({ color: 0x070b10, metalness: 0.45, roughness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.8, side: THREE.DoubleSide });
  CARM.lensGlass = new THREE.MeshPhysicalMaterial({ color: 0xdde6ee, metalness: 0.1, roughness: 0.03, transmission: 0, transparent: true, opacity: 0.38, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.6, depthWrite: false });
  CARM.lensRed = new THREE.MeshPhysicalMaterial({ color: 0x7a0808, metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.55, clearcoat: 1.0, depthWrite: false });
  CARM.housing = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.5 });
  CARM.led = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff0ff, emissiveIntensity: 0.6, roughness: 0.2 });
  CARM.chrome = new THREE.MeshStandardMaterial({ color: 0xe8ecef, metalness: 1.0, roughness: 0.12, envMapIntensity: 1.3 });
  CARM.alloy = new THREE.MeshStandardMaterial({ color: 0xc4c8cd, metalness: 0.95, roughness: 0.28 });
  CARM.darkAlloy = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.9, roughness: 0.35 });
  CARM.tire = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
  CARM.black = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.55, metalness: 0.2 });
  CARM.plastic = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.75 });
  CARM.liner = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 1, side: THREE.DoubleSide });
  CARM.caliperRed = new THREE.MeshStandardMaterial({ color: 0xc8161e, roughness: 0.4, metalness: 0.3 });
  CARM.caliperGrey = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.5, metalness: 0.6 });
  CARM.disc = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.45, metalness: 0.8 });
  // license plate
  const [pc, pg] = canvas(256, 128);
  pg.fillStyle = '#f4f4ef'; pg.fillRect(0, 0, 256, 128); pg.strokeStyle = '#1d3f8f'; pg.lineWidth = 6; pg.strokeRect(4, 4, 248, 120);
  pg.fillStyle = '#1d3f8f'; pg.font = 'bold 22px sans-serif'; pg.textAlign = 'center'; pg.fillText('MISSOURI', 128, 32);
  pg.fillStyle = '#16181c'; pg.font = 'bold 58px monospace'; pg.fillText('STL 314', 128, 98);
  CARM.plate = new THREE.MeshStandardMaterial({ map: texOf(pc, true, false), roughness: 0.5, metalness: 0.2 });
  // contact shadow
  const [sc, sg] = canvas(128);
  const gr = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = gr; sg.fillRect(0, 0, 128, 128);
  CARM.shadow = new THREE.MeshBasicMaterial({ map: texOf(sc, true, false), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // police livery
  const [lc, lg] = canvas(512, 128);
  lg.fillStyle = '#f5f6f7'; lg.fillRect(0, 0, 512, 128);
  lg.fillStyle = '#1d3f8f'; lg.fillRect(0, 84, 512, 14); lg.fillStyle = '#c8102e'; lg.fillRect(0, 100, 512, 5);
  lg.fillStyle = '#0c1a3d'; lg.font = 'bold 54px Arial, sans-serif'; lg.textAlign = 'center'; lg.fillText('POLICE', 256, 66);
  lg.font = 'bold 14px Arial, sans-serif'; lg.fillText('ST. LOUIS METROPOLITAN', 256, 122);
  CARM.livery = new THREE.MeshPhysicalMaterial({ map: texOf(lc, true, false), roughness: 0.25, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  CARM.paint = {};
  CARM.ready = true;
  return CARM;
}
function paintMat(color) {
  const M = carMats();
  if (!M.paint[color]) M.paint[color] = new THREE.MeshPhysicalMaterial({ color, metalness: 0.6, roughness: 0.25, clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.2 });
  return M.paint[color];
}
const PROFILES = {
  //        hb     hr    nose  tail  zA     zA2    zC2   zC    wr    tw
  sports: [0.74, 1.18, 0.56, 0.80, -0.20, -0.01, 0.14, 0.42, 0.34, 0.27],
  muscle: [0.88, 1.30, 0.80, 0.86, -0.13, 0.03, 0.17, 0.42, 0.36, 0.34],
  police: [0.92, 1.45, 0.76, 0.96, -0.20, -0.06, 0.20, 0.34, 0.36, 0.27],
  suv:    [1.10, 1.86, 1.00, 1.06, -0.25, -0.15, 0.45, 0.49, 0.43, 0.32],
  sedan:  [0.88, 1.42, 0.72, 0.92, -0.20, -0.06, 0.20, 0.34, 0.34, 0.25],
  taxi:   [0.88, 1.42, 0.72, 0.92, -0.20, -0.06, 0.20, 0.34, 0.34, 0.25],
};
const SEDAN_COLORS = [0x6d7f91, 0xd8dadc, 0x1b1d22, 0x23324f, 0x6a1f26, 0x9aa0a6, 0x2f4a3a];
function extrudeSide(shape, width, bevel = 0.05, curveSegments = 14) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.05, width - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments });
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2 - bevel, 0, 0);
  return geo;
}
function polyShape(pts) { const s = new THREE.Shape(); pts.forEach(([u, v], i) => (i ? s.lineTo(u, v) : s.moveTo(u, v))); s.closePath(); return s; }
function quad(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  const p = [...a, ...b, ...c, ...a, ...c, ...d];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  return g;
}
function box(w, h, d, x, y, z) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
// merge all direct static mesh children of a group by material (cuts draw calls ~5x)
function mergeStatic(group, keep, deform) {
  const byMat = new Map();
  for (const ch of [...group.children]) {
    if (!ch.isMesh || keep.has(ch)) continue;
    ch.updateMatrix();
    let g = ch.geometry.index ? ch.geometry.toNonIndexed() : ch.geometry.clone();
    g.applyMatrix4(ch.matrix);
    if (deform) { const pa = g.attributes.position; for (let i = 0; i < pa.count; i++) pa.setX(i, pa.getX(i) * deform(pa.getY(i), pa.getZ(i))); }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!byMat.has(ch.material)) byMat.set(ch.material, []);
    byMat.get(ch.material).push(g);
    group.remove(ch);
  }
  for (const [mat, list] of byMat) {
    const cat = (name, n) => { let len = 0; list.forEach((g) => (len += g.attributes[name].array.length)); const o = new Float32Array(len); let k = 0; list.forEach((g) => { o.set(g.attributes[name].array, k); k += g.attributes[name].array.length; }); return new THREE.BufferAttribute(o, n); };
    const m = new THREE.BufferGeometry();
    m.setAttribute('position', cat('position', 3)); m.setAttribute('normal', cat('normal', 3)); m.setAttribute('uv', cat('uv', 2));
    const mesh = new THREE.Mesh(m, mat);
    mesh.castShadow = mat !== CARM.shadow;
    group.add(mesh);
  }
}
function makeWheel(type, wr, tw, side, front) {
  const M = carMats();
  const pivot = new THREE.Group();
  const w = new THREE.Group();
  const tg = new THREE.CylinderGeometry(wr, wr, tw, 26, 1, true); tg.rotateZ(Math.PI / 2);
  w.add(new THREE.Mesh(tg, M.tire));
  const sw = new THREE.TorusGeometry(wr * 0.86, wr * 0.15, 8, 26); sw.rotateY(Math.PI / 2); sw.translate(side * tw * 0.46, 0, 0);
  w.add(new THREE.Mesh(sw, M.tire));
  const rimR = wr * (type === 'suv' ? 0.66 : 0.7);
  const rimMat = type === 'police' ? M.darkAlloy : M.alloy;
  const barrel = new THREE.CylinderGeometry(rimR, rimR, tw * 0.9, 22, 1, true); barrel.rotateZ(Math.PI / 2);
  w.add(new THREE.Mesh(barrel, rimMat));
  const lip = new THREE.TorusGeometry(rimR, 0.018, 6, 24); lip.rotateY(Math.PI / 2); lip.translate(side * tw * 0.45, 0, 0);
  w.add(new THREE.Mesh(lip, M.chrome));
  const disc = new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.03, 20); disc.rotateZ(Math.PI / 2); disc.translate(side * tw * 0.05, 0, 0);
  w.add(new THREE.Mesh(disc, M.disc));
  const hub = new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.24, 0.06, 12); hub.rotateZ(Math.PI / 2); hub.translate(side * tw * 0.42, 0, 0);
  w.add(new THREE.Mesh(hub, M.chrome));
  const spokes = type === 'sports' ? 5 : type === 'suv' ? 10 : type === 'muscle' ? 6 : type === 'police' ? 7 : 6;
  const sth = type === 'suv' ? 0.035 : type === 'sports' ? 0.075 : 0.06;
  for (let k = 0; k < spokes; k++) {
    const s = new THREE.BoxGeometry(0.04, rimR * 0.82, sth);
    s.translate(0, rimR * 0.48, 0);
    s.rotateX((k / spokes) * Math.PI * 2);
    s.translate(side * tw * 0.4, 0, 0);
    w.add(new THREE.Mesh(s, rimMat));
  }
  mergeStatic(w, new Set());
  pivot.add(w);
  // caliper does not spin (attached to pivot, steers with wheel)
  const cal = new THREE.Mesh(new THREE.BoxGeometry(0.07, rimR * 0.5, rimR * 0.32), type === 'sports' ? M.caliperRed : M.caliperGrey);
  cal.position.set(side * tw * 0.18, rimR * 0.42, front ? rimR * 0.35 : -rimR * 0.35);
  pivot.add(cal);
  return { pivot, w };
}

export function makeCarMesh3(type, T) {
  const M = carMats();
  const P = PROFILES[type] || PROFILES.sedan;
  const [hb, hr, nose, tail, fA, fA2, fC2, fC, wr, tw] = P;
  const L = T.len, W = T.wid;
  const zA = L * fA, zA2 = L * fA2, zC2 = L * fC2, zC = L * fC;
  const color = type === 'sedan' ? SEDAN_COLORS[Math.floor(Math.random() * SEDAN_COLORS.length)] : type === 'police' ? 0x0c0d10 : T.color;
  const paint = paintMat(color);
  const roofPaint = type === 'police' ? paintMat(0xf2f3f4) : paint;
  const g = new THREE.Group();
  const keep = new Set();
  const zf = -L * 0.32, zr = L * 0.32, clr = 0.24, ra = wr + 0.07;
  const dz = Math.sqrt(Math.max(0.01, ra * ra - (wr - clr) * (wr - clr)));
  const th0 = Math.atan2(clr - wr, dz);

  // ---- lower hull: side profile with wheel-arch cutouts ----
  const s = new THREE.Shape();
  s.moveTo(-L / 2 + 0.1, clr);
  s.lineTo(-L / 2 - 0.02, 0.42);
  s.lineTo(-L / 2, nose - 0.1);
  s.quadraticCurveTo(-L / 2 + 0.02, nose, -L / 2 + 0.22, nose + 0.01);
  s.quadraticCurveTo((-L / 2 + zA) / 2, (nose + hb) / 2 + 0.06, zA, hb);
  s.lineTo(zC, hb + (type === 'suv' ? 0 : 0.01));
  if (zC < L / 2 - 0.3) s.quadraticCurveTo((zC + L / 2) / 2, tail + 0.02, L / 2 - 0.12, tail);
  else s.lineTo(L / 2 - 0.06, hb);
  s.quadraticCurveTo(L / 2 + 0.03, tail - 0.04, L / 2 + 0.02, tail - 0.18);
  s.lineTo(L / 2, 0.42);
  s.lineTo(L / 2 - 0.1, clr);
  s.lineTo(zr + dz, clr);
  s.absarc(zr, wr, ra, th0, Math.PI - th0, false);
  s.lineTo(zf + dz, clr);
  s.absarc(zf, wr, ra, th0, Math.PI - th0, false);
  s.lineTo(-L / 2 + 0.1, clr);
  g.add(new THREE.Mesh(extrudeSide(s, W, 0.07), paint));

  // ---- greenhouse (pillars + roof), slightly narrower (tumblehome) ----
  const Wc = W * (type === 'suv' ? 0.9 : 0.84);
  const gh = polyShape([[zA, hb - 0.02], [zA2, hr], [zC2, hr], [zC, hb - 0.02]]);
  g.add(new THREE.Mesh(extrudeSide(gh, Wc, 0.08, 4), roofPaint));
  // ---- glass ----
  const y0 = hb + 0.07, y1 = hr - 0.08;
  const zw = (y) => zA + (zA2 - zA) * (y - hb) / (hr - hb);
  const zrr = (y) => zC + (zC2 - zC) * (y - hb) / (hr - hb);
  const zB = (zA2 + zC2) / 2 - (type === 'suv' ? 0.35 : 0.05);
  const winPolys = [
    [[zw(y0) + 0.12, y0], [zB - 0.07, y0], [zB - 0.07, y1], [zw(y1) + 0.12, y1]],
  ];
  if (type === 'suv') {
    const zD = zC2 - 0.75;
    winPolys.push([[zB + 0.07, y0], [zD - 0.06, y0], [zD - 0.06, y1], [zB + 0.07, y1]]);
    winPolys.push([[zD + 0.06, y0], [zrr(y0) - 0.12, y0], [zrr(y1) - 0.12, y1], [zD + 0.06, y1]]);
  } else {
    winPolys.push([[zB + 0.07, y0], [zrr(y0) - 0.16, y0], [zrr(y1) - 0.16, y1], [zB + 0.07, y1]]);
  }
  for (const side of [-1, 1]) for (const wp of winPolys) {
    const sg = new THREE.ShapeGeometry(polyShape(wp));
    sg.rotateY(-Math.PI / 2);                            // shape u -> car z (glass is double-sided)
    sg.translate(side * (Wc / 2 + 0.006), 0, 0);
    g.add(new THREE.Mesh(sg, M.glass));
  }
  // windshield & rear glass: double-offset quads sitting proud of the cabin (incl. its 0.08 bevel) -> dark tinted reflective glass
  const OUT = 0.17;
  const fN = [hr - hb, -(zA2 - zA)]; const fL = Math.hypot(fN[0], fN[1]); const fn = [fN[0] / fL, -Math.abs(fN[1]) / fL];
  const rN = [hr - hb, zC - zC2]; const rL = Math.hypot(rN[0], rN[1]); const rn = [rN[0] / rL, Math.abs(rN[1]) / rL];
  const gw0 = Wc / 2 - 0.12, gw1 = Wc / 2 - 0.22;
  const GP = (x, y, z, n) => [x, y + n[0] * OUT, z + n[1] * OUT];
  const wy0 = hb + 0.02, wy1 = hr - 0.05;
  const fB = zw(wy0), fT = zw(wy1);
  g.add(new THREE.Mesh(quad(GP(-gw0, wy0, fB, fn), GP(gw0, wy0, fB, fn), GP(gw1, wy1, fT, fn), GP(-gw1, wy1, fT, fn)), M.glass));
  const rB = zrr(wy0), rT = zrr(wy1);
  g.add(new THREE.Mesh(quad(GP(gw0, wy0, rB, rn), GP(-gw0, wy0, rB, rn), GP(-gw1, wy1, rT, rn), GP(gw1, wy1, rT, rn)), M.glass));
  // ---- trim: skirts, door seams, handles, mirrors ----
  for (const side of [-1, 1]) {
    const x = side * (W / 2 + 0.01);
    g.add(new THREE.Mesh(box(0.08, 0.12, (zr - ra) - (zf + ra) - 0.1, side * (W / 2 - 0.01), clr + 0.1, (zf + zr) / 2), M.plastic));
    for (const zz of [zB, zA + 0.05]) g.add(new THREE.Mesh(box(0.01, hb - 0.4, 0.012, x, (hb + 0.4) / 2 + 0.02, zz), M.black));
    for (const zz of [zB - 0.35, zB + 0.55]) g.add(new THREE.Mesh(box(0.03, 0.035, 0.18, x + side * 0.01, hb - 0.12, zz), M.chrome));
    const mir = new THREE.Mesh(box(0.15, 0.09, 0.12, side * (Wc / 2 + 0.16), hb + 0.14, zA + 0.24), paint); g.add(mir);
    g.add(new THREE.Mesh(box(0.14, 0.035, 0.05, side * (Wc / 2 + 0.05), hb + 0.1, zA + 0.24), M.black));
  }
  // wheel-arch liners (hide the see-through cut)
  for (const zz of [zf, zr]) {
    // Pass 5: smaller liner tucked inside the arch so it never pokes through the fender
    const lg = new THREE.CylinderGeometry(ra - 0.06, ra - 0.06, W - 0.6, 18, 1, true, -0.2, Math.PI + 0.4);
    lg.rotateZ(Math.PI / 2); lg.translate(0, wr + 0.02, zz);
    // Pass 5: low-nose cars (sports) have a hood below the arch top, so trim any liner vertex that would rise through the fender/hood
    {
      const L2 = L / 2;
      const bez = (t, p0, p1, p2) => (1 - t) * (1 - t) * p0 + 2 * (1 - t) * t * p1 + t * t * p2;
      const topAt = (z) => {
        if (z <= zA) {
          const p0 = [-L2 + 0.22, nose + 0.01], p1 = [(-L2 + zA) / 2, (nose + hb) / 2 + 0.06], p2 = [zA, hb];
          let best = p0[1];
          for (let t = 0; t <= 1.0001; t += 0.01) { if (bez(t, p0[0], p1[0], p2[0]) <= z) best = bez(t, p0[1], p1[1], p2[1]); }
          return z < -L2 + 0.22 ? nose : best;
        }
        if (z >= zC && zC < L2 - 0.3) {
          const p0 = [zC, hb + (type === 'suv' ? 0 : 0.01)], p1 = [(zC + L2) / 2, tail + 0.02], p2 = [L2 - 0.12, tail];
          let best = p0[1];
          for (let t = 0; t <= 1.0001; t += 0.01) { if (bez(t, p0[0], p1[0], p2[0]) >= z) best = bez(t, p0[1], p1[1], p2[1]); }
          return best;
        }
        return z >= zC ? tail : hb;
      };
      const lp = lg.attributes.position;
      for (let i = 0; i < lp.count; i++) {
        const cap = topAt(lp.getZ(i)) - 0.035;
        if (lp.getY(i) > cap) lp.setY(i, cap);
      }
    }
    g.add(new THREE.Mesh(lg, M.liner));
  }
  // ---- front: grille slats, recessed headlights, bumper lip, plate ----
  const fz = -L / 2 - 0.1;
  const grW = type === 'muscle' ? W * 0.7 : type === 'suv' ? W * 0.62 : type === 'sports' ? W * 0.5 : W * 0.5;
  const grH = type === 'suv' ? 0.36 : type === 'sports' ? 0.14 : 0.2;
  const grY = type === 'sports' ? 0.36 : nose - 0.2 - grH / 2 + 0.06;
  g.add(new THREE.Mesh(box(grW, grH, 0.06, 0, grY, fz + 0.02), M.black));
  for (let k = 0; k < (type === 'suv' ? 5 : 3); k++) g.add(new THREE.Mesh(box(grW - 0.04, 0.018, 0.03, 0, grY - grH / 2 + (grH * (k + 0.5)) / (type === 'suv' ? 5 : 3), fz - 0.015), type === 'police' ? M.black : M.chrome));
  if (type === 'muscle') { // chrome grille surround
    for (const yy of [grY - grH / 2 - 0.02, grY + grH / 2 + 0.02]) g.add(new THREE.Mesh(box(grW + 0.06, 0.03, 0.05, 0, yy, fz - 0.01), M.chrome));
    for (const xx of [-grW / 2 - 0.02, grW / 2 + 0.02]) g.add(new THREE.Mesh(box(0.03, grH + 0.07, 0.05, xx, grY, fz - 0.01), M.chrome));
  }
  const heads = [];
  const headMat = new THREE.MeshStandardMaterial({ color: 0xf6f2e6, emissive: 0xfff1c8, emissiveIntensity: 0.25, roughness: 0.1, metalness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x6a0a0a, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.2 });
  const hlY = type === 'sports' ? nose - 0.08 : nose - 0.14;
  for (const side of [-1, 1]) {
    const hx = side * (W / 2 - (type === 'sports' ? 0.3 : 0.28));
    const hw2 = type === 'sports' ? 0.46 : 0.4, hh2 = 0.2;
    g.add(new THREE.Mesh(box(hw2, hh2, 0.1, hx, hlY, fz + 0.05), M.housing)); // recessed dark housing
    // chrome reflector bowl hint
    g.add(new THREE.Mesh(box(hw2 - 0.05, hh2 - 0.05, 0.02, hx, hlY, fz + 0.005), M.chrome));
    if (type === 'muscle') {
      for (const off of [-0.09, 0.09]) { const c = new THREE.CylinderGeometry(0.068, 0.068, 0.04, 18); c.rotateX(Math.PI / 2); c.translate(hx + off, hlY, fz - 0.01); g.add(new THREE.Mesh(c, headMat)); }
    } else {
      // projector bulbs: 2 round LED projectors + slim LED strip
      for (const off of [-0.1, 0.1]) { const c = new THREE.CylinderGeometry(0.055, 0.06, 0.04, 18); c.rotateX(Math.PI / 2); c.translate(hx + off * hw2, hlY + 0.01, fz - 0.01); g.add(new THREE.Mesh(c, headMat)); }
    }
    g.add(new THREE.Mesh(box(hw2 - 0.06, 0.016, 0.02, hx, hlY - hh2 / 2 + 0.035, fz - 0.012), M.led)); // LED DRL strip
    // clear glass lens cover over the housing
    g.add(new THREE.Mesh(box(hw2 - 0.01, hh2 - 0.01, 0.012, hx, hlY, fz - 0.035), M.lensGlass));
  }
  g.add(new THREE.Mesh(box(W * 0.94, 0.08, 0.12, 0, clr + 0.06, -L / 2 + 0.06), M.plastic)); // lower lip
  if (type === 'sports') g.add(new THREE.Mesh(box(W * 0.9, 0.025, 0.22, 0, clr + 0.01, -L / 2 + 0.0), M.black)); // splitter
  const plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.13), M.plate); plateF.rotation.y = Math.PI; plateF.position.set(0, clr + 0.2, -L / 2 - 0.13); g.add(plateF);
  // ---- rear: taillights, plate, exhaust ----
  const rz = L / 2 + 0.1;
  const tlY = tail - 0.13;
  const tailHousing = (w, h, x, y) => { g.add(new THREE.Mesh(box(w, h, 0.06, x, y, rz - 0.02), M.housing)); };
  if (type === 'sports') {
    tailHousing(W * 0.9, 0.12, 0, tlY);
    g.add(new THREE.Mesh(box(W * 0.86, 0.045, 0.03, 0, tlY, rz + 0.01), tailMat)); // LED light bar
    for (let k = -8; k <= 8; k++) if (k % 2 === 0) g.add(new THREE.Mesh(box(0.03, 0.03, 0.02, k * (W * 0.05), tlY, rz + 0.028), tailMat));
    g.add(new THREE.Mesh(box(W * 0.9, 0.11, 0.012, 0, tlY, rz + 0.045), M.lensRed)); // red lens cover
    for (const xx of [-0.35, -0.22, 0.22, 0.35]) { const c = new THREE.CylinderGeometry(0.045, 0.05, 0.16, 14); c.rotateX(Math.PI / 2); c.translate(xx, clr + 0.04, rz - 0.02); g.add(new THREE.Mesh(c, M.chrome)); }
  } else if (type === 'muscle') {
    for (const side of [-1, 1]) {
      tailHousing(0.5, 0.2, side * (W / 2 - 0.36), tlY);
      for (const off of [-0.11, 0.11]) { const c = new THREE.CylinderGeometry(0.07, 0.07, 0.04, 16); c.rotateX(Math.PI / 2); c.translate(side * (W / 2 - 0.36) + off, tlY, rz + 0.01); g.add(new THREE.Mesh(c, tailMat)); }
      g.add(new THREE.Mesh(box(0.46, 0.17, 0.012, side * (W / 2 - 0.36), tlY, rz + 0.04), M.lensRed));
    }
    for (const side of [-1, 1]) { const c = new THREE.CylinderGeometry(0.05, 0.055, 0.2, 14); c.rotateX(Math.PI / 2); c.translate(side * 0.55, clr + 0.04, rz - 0.04); g.add(new THREE.Mesh(c, M.chrome)); }
  } else if (type === 'suv') {
    for (const side of [-1, 1]) {
      const x = side * (W / 2 - 0.1);
      tailHousing(0.2, 0.5, x, hb - 0.05);
      for (const off of [-0.15, 0, 0.15]) g.add(new THREE.Mesh(box(0.12, 0.1, 0.03, x, hb - 0.05 + off, rz + 0.01), tailMat));
      g.add(new THREE.Mesh(box(0.18, 0.47, 0.012, x, hb - 0.05, rz + 0.04), M.lensRed));
    }
  } else {
    for (const side of [-1, 1]) {
      const x = side * (W / 2 - 0.3);
      tailHousing(0.5, 0.2, x, tlY);
      for (const off of [-0.14, 0.02, 0.15]) g.add(new THREE.Mesh(box(0.1, 0.12, 0.03, x + off, tlY, rz + 0.01), tailMat));
      g.add(new THREE.Mesh(box(0.47, 0.17, 0.012, x, tlY, rz + 0.04), M.lensRed));
    }
    const c = new THREE.CylinderGeometry(0.04, 0.045, 0.16, 12); c.rotateX(Math.PI / 2); c.translate(0.5, clr + 0.04, rz - 0.04); g.add(new THREE.Mesh(c, M.chrome));
  }
  const plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.13), M.plate); plateR.position.set(0, (type === 'suv' ? hb - 0.35 : tail - 0.32), L / 2 + 0.12); g.add(plateR);
  g.add(new THREE.Mesh(box(W * 0.94, 0.1, 0.12, 0, clr + 0.08, L / 2 - 0.05), M.plastic)); // diffuser / rear lip

  // ---- per-type details ----
  if (type === 'sports') {
    for (const side of [-1, 1]) g.add(new THREE.Mesh(box(0.05, 0.16, 0.08, side * 0.55, tail + 0.08, L / 2 - 0.3), M.black));
    const wing = new THREE.Mesh(box(W * 0.92, 0.04, 0.3, 0, tail + 0.18, L / 2 - 0.28), M.black); wing.rotation.x = 0.08; g.add(wing);
    for (const side of [-1, 1]) g.add(new THREE.Mesh(box(0.025, 0.12, 0.34, side * W * 0.46, tail + 0.16, L / 2 - 0.28), M.black));
  }
  if (type === 'muscle') {
    const dome = new THREE.Mesh(box(0.7, 0.07, L * 0.3, 0, 0, 0), paint);
    dome.position.set(0, (nose + hb) / 2 + 0.07, (-L / 2 + zA) / 2 + 0.1); dome.rotation.x = Math.atan2(hb - nose, zA - (-L / 2)) * -1; g.add(dome);
    const scoop = new THREE.Mesh(box(0.42, 0.09, 0.2, 0, 0, 0), M.black); scoop.position.set(0, (nose + hb) / 2 + 0.12, (-L / 2 + zA) / 2 - 0.15); g.add(scoop);
  }
  if (type === 'police') {
    // livery door panels
    const lzA = zf + ra + 0.05, lzB = zr - ra - 0.05, ly0 = 0.42, ly1 = hb - 0.05;
    for (const side of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(lzB - lzA, ly1 - ly0), M.livery);
      pl.rotation.y = side * Math.PI / 2; pl.position.set(side * (W / 2 + 0.008), (ly0 + ly1) / 2, (lzA + lzB) / 2);
      if (side === -1) pl.scale.x = 1; g.add(pl);
    }
    // push bumper
    for (const xx of [-0.35, 0.35]) g.add(new THREE.Mesh(box(0.07, 0.5, 0.07, xx, 0.55, -L / 2 - 0.16), M.black));
    for (const yy of [0.4, 0.72]) g.add(new THREE.Mesh(box(0.9, 0.06, 0.06, 0, yy, -L / 2 - 0.18), M.black));
    // multi-lens lightbar
    const bar = new THREE.Group();
    bar.add(new THREE.Mesh(box(1.25, 0.07, 0.3, 0, 0, 0), M.black));
    const redM = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a1a, emissiveIntensity: 2.6 });
    const bluM = new THREE.MeshStandardMaterial({ color: 0x000a40, emissive: 0x2255ff, emissiveIntensity: 2.6 });
    const dimR = new THREE.MeshStandardMaterial({ color: 0x5a1010, roughness: 0.2, transparent: true, opacity: 0.85 });
    const dimB = new THREE.MeshStandardMaterial({ color: 0x10205a, roughness: 0.2, transparent: true, opacity: 0.85 });
    const rg = new THREE.Group(), bgp = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const x = 0.18 + k * 0.17;
      bar.add(new THREE.Mesh(box(0.15, 0.09, 0.26, -x, 0.075, 0), dimR)); bar.add(new THREE.Mesh(box(0.15, 0.09, 0.26, x, 0.075, 0), dimB));
      rg.add(new THREE.Mesh(box(0.13, 0.095, 0.27, -x, 0.075, 0), redM)); bgp.add(new THREE.Mesh(box(0.13, 0.095, 0.27, x, 0.075, 0), bluM));
    }
    bar.add(new THREE.Mesh(box(0.18, 0.08, 0.26, 0, 0.07, 0), new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xffffff, emissiveIntensity: 0.4 })));
    bar.add(rg, bgp);
    bar.position.set(0, hr + 0.06, (zA2 + zC2) / 2);
    g.add(bar); keep.add(bar);
    g.userData.lights = [rg, bgp];
    g.userData.policeGlow = [new THREE.PointLight(0xff2020, 0, 14), new THREE.PointLight(0x2060ff, 0, 14)];
    g.userData.policeGlow[0].position.set(-0.5, hr + 0.5, bar.position.z);
    g.userData.policeGlow[1].position.set(0.5, hr + 0.5, bar.position.z);
    g.add(...g.userData.policeGlow);
    // spotlight + antenna
    g.add(new THREE.Mesh(box(0.08, 0.08, 0.14, -Wc / 2 - 0.05, hb + 0.2, zA + 0.35), M.chrome));
    g.add(new THREE.Mesh(box(0.015, 0.5, 0.015, 0.2, hr + 0.25, zC2 - 0.1), M.black));
  }
  if (type === 'suv') {
    for (const side of [-1, 1]) {
      g.add(new THREE.Mesh(box(0.05, 0.05, (zC2 - zA2) * 0.95, side * (Wc / 2 - 0.12), hr + 0.11, (zA2 + zC2) / 2), M.alloy));
      for (const zz of [zA2 + 0.1, zC2 - 0.1]) g.add(new THREE.Mesh(box(0.06, 0.1, 0.08, side * (Wc / 2 - 0.12), hr + 0.06, zz), M.black));
      g.add(new THREE.Mesh(box(0.22, 0.05, (zr - ra) - (zf + ra) - 0.1, side * (W / 2 + 0.06), clr + 0.02, (zf + zr) / 2), M.black)); // running board
    }
  }
  if (type === 'taxi') {
    const sgn = new THREE.Mesh(box(0.6, 0.2, 0.25, 0, hr + 0.12, (zA2 + zC2) / 2), new THREE.MeshStandardMaterial({ color: 0xfff3b0, emissive: 0xffe08a, emissiveIntensity: 0.5 }));
    g.add(sgn);
  }
  // ---- wheels ----
  const wheels = [];
  for (const [x, z] of [[-1, zf], [1, zf], [-1, zr], [1, zr]]) {
    // Pass 5: the sports car's low hood sits below the raised tire top, so it gets slightly smaller wheels that stay inside the fenders
    const wwr = type === 'sports' ? 0.285 : wr;
    const { pivot, w } = makeWheel(type, wwr, tw, x, z < 0);
    pivot.position.set(x * (W / 2 - tw / 2 - 0.03), wwr + 0.085, z);
    g.add(pivot); keep.add(pivot);
    wheels.push({ pivot, w, front: z < 0 });
  }
  // ---- contact shadow ----
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.7, L + 0.9), M.shadow);
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.1; sh.renderOrder = -1;
  g.add(sh); keep.add(sh);
  // headlight beam (night)
  const beam = new THREE.Mesh(new THREE.ConeGeometry(3.2, 16, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.rotation.x = -Math.PI / 2; beam.position.set(0, 0.6, -L / 2 - 8);
  g.add(beam); keep.add(beam);
  // merge statics; head/tail meshes merge into one mesh each (keeps their own material)
  // sculpt: shoulder/tumblehome + rounded nose & tail in plan view (applied to all static body parts)
  const deform = (y, z) => {
    let k = 1;
    if (y > 0.5) k -= 0.045 * Math.min(1, (y - 0.5) / Math.max(0.1, hb - 0.5));
    if (y < 0.34) k -= 0.03;
    if (y > hb) k *= 1 - 0.15 * Math.min(1, (y - hb) / (hr - hb));
    const zf0 = -L / 2 + 0.7, zr0 = L / 2 - 0.55;
    if (z < zf0) { const t = (zf0 - z) / 0.7; k -= 0.08 * t * t; }
    if (z > zr0) { const t = (z - zr0) / 0.55; k -= 0.05 * t * t; }
    return k;
  };
  mergeStatic(g, keep, deform);
  g.userData.heads = g.children.filter((c) => c.material === headMat);
  g.userData.tails = g.children.filter((c) => c.material === tailMat);
  g.userData.beam = beam;
  g.userData.wheels = wheels;
  g.userData.wheelR = wr;
  g.traverse((o) => { if (o.isMesh && o !== beam && o !== sh) o.castShadow = true; });
  sh.castShadow = false;
  return g;
}
