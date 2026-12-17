// Polish pass 4: multi-cluster trees, tree grates, grass texture, traffic signals, street-name signs, hydrants, bins, hero buildings.
import * as THREE from 'three';

function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  return t;
}

// ---------------- grass ----------------
export function grassMaterial() {
  const rnd = mulberry(5);
  const map = canvasTex(512, 512, (g, N) => {
    g.fillStyle = '#5f8a3e'; g.fillRect(0, 0, N, N);
    // mowed stripes
    for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'; g.fillRect(0, k * N / 4, N, N / 4); }
    for (let i = 0; i < 18; i++) { const x = rnd() * N, y = rnd() * N, r = 30 + rnd() * 70; const gr = g.createRadialGradient(x, y, 0, x, y, r); const light = rnd() < 0.5; gr.addColorStop(0, light ? 'rgba(150,175,90,0.22)' : 'rgba(40,70,30,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    for (let i = 0; i < 26000; i++) {
      const x = rnd() * N, y = rnd() * N, v = rnd();
      g.strokeStyle = v < 0.33 ? 'rgba(120,160,70,0.55)' : v < 0.66 ? 'rgba(70,110,45,0.5)' : 'rgba(160,180,95,0.4)';
      g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, y - 2 - rnd() * 3); g.stroke();
    }
    // clover / dry patches
    for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(95,120,60,0.5)'; g.fillRect(rnd() * N, rnd() * N, 2, 2); }
  });
  const rough = canvasTex(256, 256, (g, N) => { g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, N, N); for (let i = 0; i < 4000; i++) { const v = 190 + rnd() * 60; g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(rnd() * N, rnd() * N, 2, 2); } }, false);
  return new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, vertexColors: true });
}

// ---------------- trees ----------------
function barkTexture() {
  const rnd = mulberry(9);
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#5a4331'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { const x = rnd() * w; g.strokeStyle = rnd() < 0.5 ? 'rgba(30,20,14,0.55)' : 'rgba(120,98,76,0.45)'; g.lineWidth = 1 + rnd() * 2; g.beginPath(); g.moveTo(x, 0); let xx = x; for (let y = 0; y < h; y += 16) { xx += (rnd() - 0.5) * 6; g.lineTo(xx, y); } g.stroke(); }
  });
}
function foliageTexture(bump = false) {
  const rnd = mulberry(3);
  return canvasTex(256, 256, (g, w) => {
    g.fillStyle = bump ? '#808080' : '#dfe8cf'; g.fillRect(0, 0, w, w);
    // dappled leaf clusters: small leaf shapes grouped, lit tops and shadowed gaps
    for (let c = 0; c < 90; c++) {
      const cx = rnd() * w, cy = rnd() * w, shade = rnd();
      for (let i = 0; i < 26; i++) {
        const x = cx + (rnd() - 0.5) * 34, y = cy + (rnd() - 0.5) * 34;
        const v = rnd();
        if (bump) g.fillStyle = v < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.3)';
        else g.fillStyle = shade < 0.35 ? (v < 0.5 ? 'rgba(40,70,25,0.55)' : 'rgba(90,130,50,0.45)') : (v < 0.5 ? 'rgba(120,165,70,0.45)' : 'rgba(200,220,140,0.35)');
        g.beginPath(); g.ellipse(x, y, 3 + rnd() * 4, 1.5 + rnd() * 2.5, rnd() * 3.14, 0, 6.3); g.fill();
      }
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = bump ? 'rgba(0,0,0,0.25)' : 'rgba(20,40,15,0.35)'; g.fillRect(rnd() * w, rnd() * w, 2 + rnd() * 3, 1 + rnd() * 2); }
  });
}
function mergeGeos(list) {
  const pos = [], nor = [], uv = [];
  for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(g.attributes.position.array); nor.push(g.attributes.normal.array); uv.push(g.attributes.uv.array); }
  const cat = (a) => { let n = 0; a.forEach((x) => (n += x.length)); const o = new Float32Array(n); let k = 0; a.forEach((x) => { o.set(x, k); k += x.length; }); return o; };
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3)); m.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3)); m.setAttribute('uv', new THREE.BufferAttribute(cat(uv), 2));
  return m;
}
export function buildTrees(scene, treePts, opts = {}) {
  const rnd = mulberry(21);
  const trunkParts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.34, 3.4, 8); trunk.translate(0, 1.7, 0); trunkParts.push(trunk);
  for (let k = 0; k < 3; k++) {
    const br = new THREE.CylinderGeometry(0.05, 0.12, 1.9, 6); br.translate(0, 0.95, 0);
    const a = (k / 3) * Math.PI * 2 + 0.4;
    br.rotateZ(0.62); br.rotateY(a); br.translate(0, 2.5, 0);
    trunkParts.push(br);
  }
  const trunkGeo = mergeGeos(trunkParts);
  const cluster = new THREE.IcosahedronGeometry(1, 2);
  const pa = cluster.attributes.position;
  for (let i = 0; i < pa.count; i++) { const f = 0.86 + ((Math.sin(pa.getX(i) * 12.9 + pa.getY(i) * 7.3 + pa.getZ(i) * 5.1) * 43758.5) % 1 + 1) % 1 * 0.26; pa.setXYZ(i, pa.getX(i) * f, pa.getY(i) * f * 0.85, pa.getZ(i) * f); }
  cluster.computeVertexNormals();
  const NCL = 5;
  const n = treePts.length;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.95 }), n);
  const leaves = new THREE.InstancedMesh(cluster, new THREE.MeshStandardMaterial({ map: foliageTexture(), bumpMap: foliageTexture(true), bumpScale: 0.6, roughness: 0.8, flatShading: false }), n * NCL);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), e = new THREE.Euler();
  const greens = [0x4f7a33, 0x5d8a38, 0x6b9440, 0x456f30, 0x7a9a48, 0x5a7f3a, 0x6f8c3c, 0x3f6a34];
  const col = new THREE.Color();
  treePts.forEach(([x, z, s], i) => {
    const rot = rnd() * Math.PI * 2;
    e.set(0, rot, 0); q.setFromEuler(e); sc.set(s, s * (0.95 + rnd() * 0.25), s);
    m4.compose(new THREE.Vector3(x, 0, z), q, sc);
    trunks.setMatrixAt(i, m4);
    const base = new THREE.Color(greens[Math.floor(rnd() * greens.length)]);
    for (let k = 0; k < NCL; k++) {
      const a = rot + (k / (NCL - 1)) * Math.PI * 2 + rnd() * 0.6;
      const top = k === NCL - 1;
      const r = top ? 0 : 1.25 + rnd() * 0.5;
      const cs = s * (top ? 1.9 : 1.45 + rnd() * 0.45);
      pos.set(x + Math.cos(a) * r * s, (top ? 5.9 : 4.5 + rnd() * 0.9) * s, z + Math.sin(a) * r * s);
      e.set(rnd() * 0.6, rnd() * 6.28, rnd() * 0.6); q.setFromEuler(e);
      sc.set(cs, cs * (0.8 + rnd() * 0.2), cs);
      m4.compose(pos, q, sc);
      leaves.setMatrixAt(i * NCL + k, m4);
      col.copy(base).offsetHSL((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.12 + (top ? 0.04 : 0));
      leaves.setColorAt(i * NCL + k, col);
    }
  });
  trunks.castShadow = true; leaves.castShadow = true;
  scene.add(trunks, leaves);
  // tree grates: downtown sidewalk trees (not in parks)
  if (opts.grateAt) {
    const gratePts = treePts.filter(([x, z]) => opts.grateAt(x, z));
    const gt = canvasTex(64, 64, (g) => { g.fillStyle = '#1b1c1e'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#3a3b3e'; g.lineWidth = 2; for (let k = 4; k < 64; k += 7) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 64); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(64, k); g.stroke(); } g.fillStyle = '#4a3a28'; g.beginPath(); g.arc(32, 32, 9, 0, 6.3); g.fill(); });
    const gg = new THREE.PlaneGeometry(1.7, 1.7); gg.rotateX(-Math.PI / 2);
    const grates = new THREE.InstancedMesh(gg, new THREE.MeshStandardMaterial({ map: gt, roughness: 0.8, metalness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), Math.max(1, gratePts.length));
    gratePts.forEach(([x, z], i) => { m4.makeTranslation(x, 0.07, z); grates.setMatrixAt(i, m4); });
    grates.count = gratePts.length;
    grates.receiveShadow = true;
    scene.add(grates);
    return { trunks, leaves, grates: gratePts.length };
  }
  return { trunks, leaves };
}

// ---------------- street furniture ----------------
function distToSeg(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz || 1; let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (ax + dx * t), pz - (az + dz * t)); }
function shortName(n) {
  if (!n) return null;
  let s = n.toUpperCase().replace(/^NORTH |^SOUTH /, '');
  const m = s.match(/^(\d+)(ST|ND|RD|TH) STREET$/); if (m) return m[1] + m[2] + ' ST';
  return s.replace(/ STREET$/, ' ST').replace(/ AVENUE$/, ' AVE').replace(/ BOULEVARD$/, ' BLVD');
}
function signTexture(a, b) {
  return canvasTex(512, 128, (g) => {
    g.fillStyle = '#0f6b3a'; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#f2f2f2'; g.lineWidth = 5; g.strokeRect(8, 8, 496, 112);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 34px Arial'; g.fillText(a, 256, 40);
    g.font = 'bold 34px Arial'; g.fillText(b, 256, 90);
  });
}
function bladeTexture(text) {
  return canvasTex(512, 100, (g) => {
    g.fillStyle = '#0d6335'; g.fillRect(0, 0, 512, 100);
    g.strokeStyle = '#f4f4f4'; g.lineWidth = 5; g.strokeRect(7, 7, 498, 86);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 62; g.font = 'bold ' + size + 'px Arial, sans-serif';
    while (g.measureText(text).width > 460 && size > 24) { size -= 3; g.font = 'bold ' + size + 'px Arial, sans-serif'; }
    g.fillText(text, 256, 53);
  });
}
function signalHeadTexture() {
  return canvasTex(64, 192, (g) => {
    g.fillStyle = '#f4b400'; g.fillRect(0, 0, 64, 192);
    g.fillStyle = '#111'; [32, 96, 160].forEach((y) => { g.beginPath(); g.arc(32, y, 26, 0, 6.3); g.fill(); });
    g.fillStyle = '#ff2a2a'; g.beginPath(); g.arc(32, 32, 19, 0, 6.3); g.fill();
    g.fillStyle = '#5a4600'; g.beginPath(); g.arc(32, 96, 19, 0, 6.3); g.fill();
    g.fillStyle = '#1fbf4a'; g.beginPath(); g.arc(32, 160, 19, 0, 6.3); g.fill();
  });
}
export function addStreetscape(scene, data, world) {
  const roads = data.roads.filter((r) => r.n && r.k !== 'pedestrian' && r.k !== 'footway' && r.k !== 'steps');
  // intersections: shared endpoints between differently named roads
  const ends = new Map();
  for (const r of roads) for (const p of [r.p[0], r.p[r.p.length - 1]]) {
    const key = Math.round(p[0] / 2) + ',' + Math.round(p[1] / 2);
    if (!ends.has(key)) ends.set(key, { x: p[0], z: p[1], names: new Set() });
    ends.get(key).names.add(r.n);
  }
  const inter = [];
  for (const e of ends.values()) {
    if (e.names.size < 2) continue;
    if (inter.some((o) => Math.hypot(o.x - e.x, o.z - e.z) < 22)) continue;
    if (world.inAnyBuilding(e.x, e.z)) continue;
    inter.push({ x: e.x, z: e.z, names: [...e.names] });
  }
  const rnd = mulberry(77);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3136, roughness: 0.55, metalness: 0.6 });
  const sigTex = signalHeadTexture();
  const sigMat = new THREE.MeshBasicMaterial({ map: sigTex });
  const sigSide = new THREE.MeshStandardMaterial({ color: 0xf4b400, roughness: 0.5 });
  const poles = [], arms = [], heads = [], signMeshes = [];
  for (const it of inter) {
    // corner: offset from intersection centre toward a sidewalk corner
    const cx = it.x + 7.5, cz = it.z + 7.5;
    if (world.inAnyBuilding(cx, cz)) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 6.2, 8), poleMat); pole.position.set(cx, 3.1, cz); pole.castShadow = true; scene.add(pole);
    // horizontal mast arm over the street
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.2, 6), poleMat); arm.rotation.z = Math.PI / 2; arm.position.set(cx - 2.6, 5.9, cz); scene.add(arm);
    // Pass 5: signal heads hang from the overhead mast arm, facing traffic; signs mounted lower on the pole, clear of the heads
    for (const [hx, hz] of [[cx - 4.6, cz], [cx - 2.4, cz]]) {
      const hang = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), poleMat); hang.position.set(hx, 5.72, hz); scene.add(hang);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.2, 0.36), [sigSide, sigSide, sigSide, sigSide, sigMat, sigMat]);
      head.position.set(hx, 4.95, hz); scene.add(head);
      for (const ly of [5.35, 4.95, 4.55]) { const vs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.16, 10, 1, true, 0, Math.PI), poleMat); vs.rotation.x = Math.PI / 2; vs.rotation.z = Math.PI; vs.position.set(hx, ly + 0.1, hz - 0.2); scene.add(vs); }
    }
    // side-facing head on the pole for the cross street
    const sideHead = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.2, 0.36), [sigSide, sigSide, sigMat, sigMat, sigSide, sigSide]);
    sideHead.position.set(cx + 0.3, 4.6, cz); scene.add(sideHead);
    // street name signs: thin boxes with a correctly-oriented face on BOTH sides (no mirrored text)
    const nm = [...new Set(it.names.map(shortName).filter(Boolean))];
    const mkBlade = (text, ry, y) => {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 0.05), new THREE.MeshStandardMaterial({ color: 0x0f6b3a, roughness: 0.5 }));
      grp.add(body);
      const mat = new THREE.MeshStandardMaterial({ map: bladeTexture(text), roughness: 0.5 });
      const f = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.5), mat); f.position.z = 0.027; grp.add(f);
      const bk = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.5), mat); bk.position.z = -0.027; bk.rotation.y = Math.PI; grp.add(bk);
      grp.rotation.y = ry; grp.position.set(cx, y, cz);
      scene.add(grp);
    };
    mkBlade(nm[0] || 'MARKET ST', 0, 3.95);
    mkBlade(nm[1] || nm[0] || 'BROADWAY', Math.PI / 2, 3.4);
    poles.push(it);
  }
  // hydrants & trash bins along sidewalks of named streets
  const hyd = [], bins = [];
  for (const r of roads) {
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 30) continue;
      const t = 0.3 + rnd() * 0.4;
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
      const off = r.w / 2 + 3.0;
      for (const s of [1, -1]) {
        const px = x + nx * off * s, pz = z + nz * off * s;
        if (world.inAnyBuilding(px, pz)) continue;
        if (rnd() < 0.45 && hyd.every((h) => Math.hypot(h[0] - px, h[1] - pz) > 45)) hyd.push([px, pz]);
        else if (rnd() < 0.5 && bins.every((h) => Math.hypot(h[0] - px, h[1] - pz) > 30)) bins.push([px, pz]);
      }
    }
  }
  const m4 = new THREE.Matrix4();
  const hydGeo = mergeGeos([
    new THREE.CylinderGeometry(0.2, 0.24, 0.7, 10).translate(0, 0.35, 0),
    new THREE.SphereGeometry(0.2, 10, 6).translate(0, 0.72, 0),
    new THREE.CylinderGeometry(0.27, 0.27, 0.06, 10).translate(0, 0.05, 0),
    new THREE.CylinderGeometry(0.08, 0.08, 0.16, 8).rotateZ(Math.PI / 2).translate(0.24, 0.45, 0),
    new THREE.CylinderGeometry(0.08, 0.08, 0.16, 8).rotateZ(Math.PI / 2).translate(-0.24, 0.45, 0),
  ]);
  const hyds = new THREE.InstancedMesh(hydGeo, new THREE.MeshStandardMaterial({ color: 0xc8202a, roughness: 0.45, metalness: 0.3 }), Math.max(1, hyd.length));
  hyd.forEach(([x, z], i) => { m4.makeRotationY(rnd() * 6.28); m4.setPosition(x, 0.06, z); hyds.setMatrixAt(i, m4); });
  hyds.count = hyd.length; hyds.castShadow = true; scene.add(hyds);
  const binGeo = mergeGeos([new THREE.CylinderGeometry(0.36, 0.32, 1.0, 12).translate(0, 0.5, 0), new THREE.CylinderGeometry(0.4, 0.4, 0.06, 12).translate(0, 1.02, 0)]);
  const binsM = new THREE.InstancedMesh(binGeo, new THREE.MeshStandardMaterial({ color: 0x23282b, roughness: 0.6, metalness: 0.5 }), Math.max(1, bins.length));
  bins.forEach(([x, z], i) => { m4.makeTranslation(x, 0.06, z); binsM.setMatrixAt(i, m4); });
  binsM.count = bins.length; binsM.castShadow = true; scene.add(binsM);
  return { intersections: poles.length, hydrants: hyd.length, bins: bins.length, names: poles.map((p) => p.names.map(shortName).join(' / ')) };
}

// ---------------- hero buildings ----------------
function centroid(r) { return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]; }
function edges(ring, cb) {
  let area = 0; for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; }
  const ccw = area > 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c = ring[(i + 1) % ring.length];
    const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 2) continue;
    let nx = dz / len, nz = -dx / len; if (!ccw) { nx = -nx; nz = -nz; }
    cb({ a, c, dx, dz, len, nx, nz, ang: Math.atan2(dx, dz), mx: (a[0] + c[0]) / 2, mz: (a[1] + c[1]) / 2 });
  }
}
function obox(len, h, d, x, y, z, ang) { const g = new THREE.BoxGeometry(d, h, len); g.rotateY(ang); g.translate(x, y, z); return g; }
function merged(geoms) { return mergeGeos(geoms); }
export function addHeroBuildings(scene, data, world) {
  const info = {};
  // ---- Wainwright Building: Sullivan terracotta, vertical piers, ornate frieze & cornice ----
  const wb = data.buildings.find((b) => b.n === 'Wainwright Building');
  if (wb) {
    const piers = [], frieze = [], spandrels = [];
    const h = wb.h || 41;
    edges(wb.p, (e) => {
      if (world.inAnyBuilding(e.mx + e.nx * 2, e.mz + e.nz * 2)) return;
      const n = Math.max(2, Math.round(e.len / 3.2));
      for (let k = 0; k <= n; k++) {
        const t = -e.len / 2 + (e.len * k) / n;
        piers.push(obox(0.9, h - 7, 0.55, e.mx + (e.dx / e.len) * t + e.nx * 0.25, 5 + (h - 7) / 2, e.mz + (e.dz / e.len) * t + e.nz * 0.25, e.ang));
      }
      const floors = Math.floor((h - 9) / 3.6);
      for (let f = 0; f < floors; f++) spandrels.push(obox(e.len, 0.9, 0.18, e.mx + e.nx * 0.08, 8.6 + f * 3.6, e.mz + e.nz * 0.08, e.ang));
      frieze.push(obox(e.len + 0.4, 2.6, 0.5, e.mx + e.nx * 0.22, h - 3.2, e.mz + e.nz * 0.22, e.ang));
      frieze.push(obox(e.len + 0.8, 0.7, 1.1, e.mx + e.nx * 0.5, h - 1.4, e.mz + e.nz * 0.5, e.ang));
      frieze.push(obox(e.len + 0.3, 0.5, 0.4, e.mx + e.nx * 0.2, 4.8, e.mz + e.nz * 0.2, e.ang));
    });
    const terra = new THREE.MeshStandardMaterial({ color: 0x8e3b2a, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x6e2e22, roughness: 0.85 });
    const orn = new THREE.MeshStandardMaterial({ color: 0xa8503a, roughness: 0.75 });
    if (piers.length) { const m = new THREE.Mesh(merged(piers), terra); m.castShadow = true; scene.add(m); }
    if (spandrels.length) scene.add(new THREE.Mesh(merged(spandrels), dark));
    if (frieze.length) { const m = new THREE.Mesh(merged(frieze), orn); m.castShadow = true; scene.add(m); }
    info.wainwright = [piers.length, frieze.length];
  }
  // ---- Laclede's Landing: weathered brick warehouses north of the Eads Bridge / Arch grounds, cast-iron ground floors ----
  const landing = data.buildings.filter((b) => { if (b.stadium || !b.p.length) return false; const [cx, cz] = centroid(b.p); return cx > -330 && cx < 120 && cz < -150 && cz > -430; });
  const castIron = [], ironCols = [];
  for (const b of landing) {
    if ((b.h || 12) > 30) continue;
    edges(b.p, (e) => {
      if (e.len < 8 || world.inAnyBuilding(e.mx + e.nx * 2.5, e.mz + e.nz * 2.5)) return;
      castIron.push(obox(e.len, 0.55, 0.35, e.mx + e.nx * 0.18, 4.4, e.mz + e.nz * 0.18, e.ang));
      const n = Math.max(2, Math.round(e.len / 3.4));
      for (let k = 0; k <= n; k++) {
        const t = -e.len / 2 + 0.3 + ((e.len - 0.6) * k) / n;
        const cg = new THREE.CylinderGeometry(0.16, 0.2, 4.1, 8);
        cg.translate(e.mx + (e.dx / e.len) * t + e.nx * 0.3, 2.1, e.mz + (e.dz / e.len) * t + e.nz * 0.3);
        ironCols.push(cg);
      }
    });
  }
  if (castIron.length) scene.add(new THREE.Mesh(merged([...castIron, ...ironCols]), new THREE.MeshStandardMaterial({ color: 0x2a332c, roughness: 0.55, metalness: 0.5 })));
  info.landing = landing.length;
  // ---- One Metropolitan Square: granite piers at the base of the tiered tower ----
  const ms = data.buildings.find((b) => b.n === 'One Metropolitan Square');
  if (ms) {
    const g = [];
    edges(ms.p, (e) => {
      const n = Math.max(2, Math.round(e.len / 4));
      for (let k = 0; k <= n; k++) { const t = -e.len / 2 + (e.len * k) / n; g.push(obox(1.1, 12, 0.7, e.mx + (e.dx / e.len) * t + e.nx * 0.3, 6, e.mz + (e.dz / e.len) * t + e.nz * 0.3, e.ang)); }
    });
    if (g.length) scene.add(new THREE.Mesh(merged(g), new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 0.45, metalness: 0.15 })));
    info.metSquare = g.length;
  }
  // ---- Hilton at the Ballpark / Ballpark Village edge: modern glass-and-panel base banding ----
  const hilton = data.buildings.filter((b) => ['Hilton St. Louis at the Ballpark', 'Ballpark Village', 'Live! By Loews'].includes(b.n));
  const bands = [];
  for (const b of hilton) edges(b.p, (e) => { if (world.inAnyBuilding(e.mx + e.nx * 2.5, e.mz + e.nz * 2.5)) return; bands.push(obox(e.len, 0.35, 0.3, e.mx + e.nx * 0.16, 5.2, e.mz + e.nz * 0.16, e.ang)); });
  if (bands.length) scene.add(new THREE.Mesh(merged(bands), new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.35, metalness: 0.6 })));
  info.ballpark = hilton.length;
  return info;
}
