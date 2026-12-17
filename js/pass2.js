// Polish pass 2: Civil Courts pyramid, One Metropolitan Square tiers, plaza details, night lighting rigs.
import * as THREE from 'three';

function centroid(r) { return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]; }
function extent(r) {
  const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
}

export function addPass2(scene, data, world) {
  const extras = { nightLights: [], halos: null, archLights: [], buschLights: [] };

  // ---------- Civil Courts Building: stepped pyramid roof ----------
  const cc = data.buildings.find((b) => b.n === 'Old Municipal Courts Building');
  if (cc) {
    const [cx, cz] = centroid(cc.p);
    const [ex, ez] = extent(cc.p);
    const base = cc.h || 22;
    const stone = new THREE.MeshStandardMaterial({ color: 0xd6d0c4, roughness: 0.85 });
    const grp = new THREE.Group();
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(ex, ez) * 0.36, Math.min(ex, ez) * 0.4, 6, 8), stone);
    drum.position.y = base + 3; grp.add(drum);
    let y = base + 6, rad = Math.min(ex, ez) * 0.36;
    for (let i = 0; i < 6; i++) {
      const step = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.82, rad, 2.2, 4), stone);
      step.rotation.y = Math.PI / 4;
      step.position.y = y + 1.1;
      grp.add(step);
      y += 2.2; rad *= 0.82;
    }
    const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 1.1, 3, 4), new THREE.MeshStandardMaterial({ color: 0x6f7a74, metalness: 0.4, roughness: 0.5 }));
    cap.rotation.y = Math.PI / 4; cap.position.y = y + 1.5; grp.add(cap);
    grp.position.set(cx, 0, cz);
    grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(grp);
    extras.civilCourts = [cx, cz];
  }

  // ---------- One Metropolitan Square: tiered modern tower ----------
  const ms = data.buildings.find((b) => b.n === 'One Metropolitan Square');
  if (ms) {
    const [cx, cz] = centroid(ms.p);
    const [ex, ez] = extent(ms.p);
    const grp = new THREE.Group();
    const glass = new THREE.MeshStandardMaterial({ color: 0x6d7f92, metalness: 0.7, roughness: 0.22 });
    const band = new THREE.MeshStandardMaterial({ color: 0xb9c2ca, metalness: 0.5, roughness: 0.35 });
    // OSM height is only 30 m; the real tower is ~181 m. Build tiers upward from the existing block.
    let y = Math.max(ms.h || 30, 30);
    const tiers = [[0.98, 70], [0.86, 40], [0.72, 28], [0.55, 14]];
    for (const [f, h] of tiers) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ex * 0.92 * f, h, ez * 0.92 * f), glass);
      m.position.y = y + h / 2; grp.add(m);
      const b = new THREE.Mesh(new THREE.BoxGeometry(ex * 0.92 * f + 0.6, 1.2, ez * 0.92 * f + 0.6), band);
      b.position.y = y + h; grp.add(b);
      y += h;
    }
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 18, 8), band);
    spire.position.y = y + 9; grp.add(spire);
    grp.position.set(cx, 0, cz);
    grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(grp);
    // raise collider so cars/players don't... it's a building footprint already; fine.
    extras.metSquare = [cx, cz];
  }

  // ---------- Plaza details: fountains, benches, planters (instanced) ----------
  const spots = [];
  for (const name of ['Kiener Plaza', 'Citygarden']) {
    const park = data.parks.find((p) => p.n === name);
    if (!park) continue;
    const [cx, cz] = centroid(park.p);
    spots.push({ name, cx, cz, ring: park.p });
  }
  const benchPts = [], planterPts = [];
  for (const s of spots) {
    // fountain
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.4, 0.6, 28), new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.8 }));
    basin.position.set(s.cx, 0.3, s.cz); scene.add(basin);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.1, 28), new THREE.MeshStandardMaterial({ color: 0x4d8fb0, metalness: 0.6, roughness: 0.15 }));
    water.position.set(s.cx, 0.62, s.cz); scene.add(water);
    const jetMat = new THREE.MeshStandardMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.65 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 2.6 + (i % 2) * 1.2, 6), jetMat);
      jet.position.set(s.cx + Math.cos(a) * 2.2, 1.8, s.cz + Math.sin(a) * 2.2);
      scene.add(jet);
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = 12 + (i % 2) * 4;
      const x = s.cx + Math.cos(a) * r, z = s.cz + Math.sin(a) * r;
      if (world.inAnyBuilding(x, z)) continue;
      if (i % 2 === 0) benchPts.push([x, z, a + Math.PI / 2]);
      else planterPts.push([x, z]);
    }
  }
  if (benchPts.length) {
    const benchGeo = new THREE.BoxGeometry(2.0, 0.12, 0.6); benchGeo.translate(0, 0.5, 0);
    const benches = new THREE.InstancedMesh(benchGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.8 }), benchPts.length);
    const m = new THREE.Matrix4();
    benchPts.forEach(([x, z, ry], i) => { m.makeRotationY(ry); m.setPosition(x, 0, z); benches.setMatrixAt(i, m); });
    benches.castShadow = true; scene.add(benches);
  }
  if (planterPts.length) {
    const potGeo = new THREE.CylinderGeometry(0.9, 0.7, 0.8, 10); potGeo.translate(0, 0.4, 0);
    const bushGeo = new THREE.IcosahedronGeometry(1.0, 0); bushGeo.translate(0, 1.3, 0);
    const pots = new THREE.InstancedMesh(potGeo, new THREE.MeshStandardMaterial({ color: 0x8d8478 }), planterPts.length);
    const bush = new THREE.InstancedMesh(bushGeo, new THREE.MeshStandardMaterial({ color: 0x4f7f36, flatShading: true }), planterPts.length);
    const m = new THREE.Matrix4();
    planterPts.forEach(([x, z], i) => { m.identity(); m.setPosition(x, 0, z); pots.setMatrixAt(i, m); bush.setMatrixAt(i, m); });
    scene.add(pots, bush);
  }

  // ---------- Night rig: Arch & Busch uplighting, landmark glows ----------
  const addUp = (x, y, z, color, intensity, dist) => {
    const l = new THREE.PointLight(color, 0, dist, 1.4);
    l.position.set(x, y, z);
    scene.add(l);
    extras.nightLights.push({ light: l, intensity });
    return l;
  };
  // Arch legs
  const ax = -16.8, az = 9.0;
  const ang = THREE.MathUtils.degToRad(-72.494);
  for (const s of [-1, 1]) {
    addUp(ax + Math.cos(ang) * s * 80, 6, az + Math.sin(ang) * s * 80, 0xdfeaff, 900, 160);
    addUp(ax + Math.cos(ang) * s * 40, 4, az + Math.sin(ang) * s * 40 + 30, 0xcfe0ff, 500, 140);
  }
  addUp(-16.8, 30, 60, 0xd0e0ff, 600, 200);
  // Busch
  const lm = data.landmarks['Busch Stadium'] || [-705, 230];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    addUp(lm[0] + Math.cos(a) * 135, 8, lm[1] + Math.sin(a) * 135, 0xffe2b8, 700, 170);
  }
  extras.setNight = (k) => {
    for (const n of extras.nightLights) n.light.intensity = n.intensity * k;
    if (extras.halos) extras.halos.material.opacity = 0.55 * k;
  };
  return extras;
}

// Streetlight halos (night): additive sprites as instanced billboards approximated by small spheres.
export function addLampHalos(scene, lampPositions) {
  if (!lampPositions || !lampPositions.length) return null;
  // Pass 7: soft radial-gradient glow sprite instead of a solid sphere
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cg = cv.getContext('2d');
  const grd = cg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,236,190,1)'); grd.addColorStop(0.18, 'rgba(255,206,130,0.55)'); grd.addColorStop(0.5, 'rgba(255,180,100,0.14)'); grd.addColorStop(1, 'rgba(255,170,90,0)');
  cg.fillStyle = grd; cg.fillRect(0, 0, 64, 64);
  const geo = new THREE.SphereGeometry(0.9, 8, 6);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), side: THREE.DoubleSide, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.2, 2.2), mat, lampPositions.length);
  mesh.onBeforeRender = (renderer, scene, camera) => { // face the camera
    const q = camera.quaternion; const e = new THREE.Matrix4().makeRotationFromQuaternion(q);
    const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m4); pos.setFromMatrixPosition(m4); m4.copy(e); m4.setPosition(pos); mesh.setMatrixAt(i, m4); }
    mesh.instanceMatrix.needsUpdate = true;
  };
  const m = new THREE.Matrix4();
  // Pass 7: center each halo on the lamp head at the end of the arm (2.0 m out along local +z)
  lampPositions.forEach(([x, z, ry], i) => { const a = ry || 0; m.identity(); m.setPosition(x + Math.sin(a) * 2.0, 7.62, z + Math.cos(a) * 2.0); mesh.setMatrixAt(i, m); });
  scene.add(mesh);
  return mesh;
}

// ---------- Pass 2 detail: storefronts, awnings, cornices, rooftop penthouses, landmark upgrades ----------
function mergedColored(items) {
  const pos = [], nor = [], col = [];
  for (const [g0, color] of items) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(g.attributes.position.array); nor.push(g.attributes.normal.array);
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < g.attributes.position.count; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
    col.push(c);
  }
  const cat = (arrs) => { let n = 0; arrs.forEach((a) => (n += a.length)); const o = new Float32Array(n); let k = 0; arrs.forEach((a) => { o.set(a, k); k += a.length; }); return o; };
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3));
  m.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3));
  m.setAttribute('color', new THREE.BufferAttribute(cat(col), 3));
  return m;
}
function orientedBox(len, h, d, x, y, z, angle) {
  const g = new THREE.BoxGeometry(d, h, len);
  g.rotateY(angle);
  g.translate(x, y, z);
  return g;
}

function storefrontTexture(glowOnly) {
  const W = 512, H = 256;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.fillStyle = glowOnly ? '#000000' : '#2c3a48'; g.fillRect(0, 0, W, H);
  const cols = 4, transom = 46, base = 222;
  for (let c = 0; c < cols; c++) {
    const x0 = c * (W / cols) + 9, w = W / cols - 18;
    const door = c === 2;
    // display glass with interior hint
    const lit = rnd();
    const grad = g.createLinearGradient(0, transom, 0, base);
    if (glowOnly) {
      const a = door ? 0.55 : 0.45 + lit * 0.5;
      grad.addColorStop(0, `rgba(255,196,120,${a})`); grad.addColorStop(1, `rgba(255,150,70,${a * 0.55})`);
    } else {
      grad.addColorStop(0, door ? '#8fb0cc' : `rgb(${118 + lit * 30 | 0},${156 + lit * 26 | 0},${190 + lit * 20 | 0})`);
      grad.addColorStop(0.6, door ? '#6f93b2' : `rgb(${84 + lit * 24 | 0},${118 + lit * 22 | 0},${150 + lit * 18 | 0})`);
      grad.addColorStop(1, '#4e6a82');
    }
    g.fillStyle = grad; g.fillRect(x0, transom + 6, w, base - transom - 6);
    if (!glowOnly && !door) {
      // faint interior shapes: shelves / mannequin hints
      g.fillStyle = 'rgba(230,190,130,0.32)';
      for (let k = 0; k < 3; k++) g.fillRect(x0 + 8, transom + 60 + k * 36, w - 16, 4);
      g.fillStyle = 'rgba(230,200,160,0.14)'; g.fillRect(x0 + w * 0.62, transom + 70, 12, 90);
      g.fillStyle = 'rgba(255,214,140,0.75)'; for (const px of [0.3, 0.7]) { g.beginPath(); g.arc(x0 + w * px, transom + 40, 5, 0, 6.3); g.fill(); }
      g.fillStyle = 'rgba(235,225,205,0.55)'; g.fillRect(x0 + w * 0.08, transom + 80, w * 0.2, 34);
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.moveTo(x0 + w * 0.35, base); g.lineTo(x0 + w * 0.85, transom + 6); g.lineTo(x0 + w * 0.95, transom + 6); g.lineTo(x0 + w * 0.45, base); g.fill();
      // sky reflection streak
      g.fillStyle = 'rgba(235,245,255,0.38)'; g.beginPath(); g.moveTo(x0, base); g.lineTo(x0 + w * 0.55, transom + 6); g.lineTo(x0 + w * 0.8, transom + 6); g.lineTo(x0 + w * 0.25, base); g.fill();
    }
    if (door) {
      g.strokeStyle = glowOnly ? 'rgba(255,200,130,0.9)' : '#3a3f45'; g.lineWidth = 4;
      g.strokeRect(x0 + w * 0.12, transom + 30, w * 0.76, base - transom - 30);
      g.beginPath(); g.moveTo(x0 + w * 0.5, transom + 30); g.lineTo(x0 + w * 0.5, base); g.stroke();
      if (!glowOnly) { g.fillStyle = '#d8dde2'; g.fillRect(x0 + w * 0.43, transom + 105, 3, 26); g.fillRect(x0 + w * 0.54, transom + 105, 3, 26);
        g.fillStyle = '#9aa1a8'; g.fillRect(x0 + w * 0.14, base - 18, w * 0.34, 16); g.fillRect(x0 + w * 0.52, base - 18, w * 0.34, 16); }
    }
    // transom glass
    g.fillStyle = glowOnly ? 'rgba(255,190,110,0.5)' : '#8fb0c8'; g.fillRect(x0, 8, w, transom - 14);
  }
  // frames / mullions
  g.fillStyle = glowOnly ? '#000000' : '#6d7378';
  for (let c = 0; c <= cols; c++) g.fillRect(c * (W / cols) - 5, 0, 10, H);
  g.fillRect(0, 0, W, 8); g.fillRect(0, transom - 6, W, 12); g.fillRect(0, base, W, H - base);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function mergedStorefront(items) {
  const pos = [], nor = [], uv = [];
  for (const [g0] of items) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const pa = g.attributes.position.array, na = g.attributes.normal.array, ua = g.attributes.uv.array;
    const rep = g.userData.rep || 1;
    pos.push(pa); nor.push(na);
    const u2 = new Float32Array(ua.length);
    for (let i = 0; i < ua.length; i += 2) {
      if (g.userData.door) { u2[i] = 0.5 + ua[i] * 0.25; u2[i + 1] = ua[i + 1]; } // show the door bay
      else { u2[i] = ua[i] * rep; u2[i + 1] = ua[i + 1]; }
    }
    uv.push(u2);
  }
  const cat = (arrs) => { let n = 0; arrs.forEach((a) => (n += a.length)); const o = new Float32Array(n); let k = 0; arrs.forEach((a) => { o.set(a, k); k += a.length; }); return o; };
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3));
  m.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3));
  m.setAttribute('uv', new THREE.BufferAttribute(cat(uv), 2));
  return m;
}
export function addDetail(scene, data, world) {
  const items = [];
  const glassDark = new THREE.Color(0x1c2630);
  const frame = new THREE.Color(0x3b3632);
  const awningCols = [0x8e2b2b, 0x2b5d3a, 0x2b3f6e, 0xb08a3a, 0x6b2b4a].map((c) => new THREE.Color(c));
  const trim = new THREE.Color(0xe3dccd);
  const roofDetail = new THREE.Color(0x9a9a96);
  const granite = new THREE.Color(0x3d3a38);
  const castIron = new THREE.Color(0x1f2622);
  const doorGlass = new THREE.Color(0x2a3440);
  const glassItems = [];
  const ao = { pos: [], uv: [] };
  const chillers = [], vents = [], antennas = [];
  let bi = 0, count = 0;
  for (const b of data.buildings) {
    bi++;
    if (b.stadium || b.p.length < 3) continue;
    const h = b.h || 15;
    if (h < 6) continue;
    const ring = b.p;
    // signed area for outward normal
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; }
    const ccw = area > 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const dx = c[0] - a[0], dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len > 0.5) {
        // ambient-occlusion strip on the ground hugging the wall
        let ox = dz / len, oz = -dx / len; if (!ccw) { ox = -ox; oz = -oz; }
        const w = 1.3, y = 0.105;
        ao.pos.push(a[0], y, a[1], c[0], y, c[1], c[0] + ox * w, y, c[1] + oz * w, a[0], y, a[1], c[0] + ox * w, y, c[1] + oz * w, a[0] + ox * w, y, a[1] + oz * w);
        ao.uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      }
      if (len < 7) continue;
      // outward normal
      let nx = dz / len, nz = -dx / len;
      if (!ccw) { nx = -nx; nz = -nz; }
      const ang = Math.atan2(dx, dz);
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      // skip edges facing another building closely (not street-facing)
      if (world.inAnyBuilding(mx + nx * 2.5, mz + nz * 2.5)) continue;
      const usable = len - 2;
      const style = b._style || 'brick';
      // granite plinth along the base
      items.push([orientedBox(len, 0.7, 0.3, mx + nx * 0.12, 0.35, mz + nz * 0.12, ang), granite]);
      // tall storefront / lobby glass (own glowing material)
      { const sg = orientedBox(usable, 3.3, 0.14, mx + nx * 0.08, 2.35, mz + nz * 0.08, ang); sg.userData.rep = usable / 3.0; glassItems.push([sg, glassDark]); }
      // mullions or cast-iron columns (lofts)
      const loft = style === 'loft';
      const nm = Math.max(1, Math.floor(usable / (loft ? 3.2 : 2.6)));
      for (let k = 0; k <= nm; k++) {
        const t = -usable / 2 + (usable * k) / nm;
        const px = mx + (dx / len) * t + nx * 0.16, pz = mz + (dz / len) * t + nz * 0.16;
        if (loft) { const col = new THREE.CylinderGeometry(0.17, 0.2, 3.9, 10); col.translate(px + nx * 0.08, 2.65, pz + nz * 0.08); items.push([col, castIron]); }
        else items.push([orientedBox(0.14, 3.3, 0.2, px, 2.35, pz, ang), frame]);
      }
      // framed entryway on longer frontages
      if (len > 14) {
        const ex = mx + nx * 0.3, ez = mz + nz * 0.3;
        for (const sgn of [-1, 1]) items.push([orientedBox(0.45, 3.6, 0.6, ex + (dx / len) * sgn * 1.4, 2.5, ez + (dz / len) * sgn * 1.4, ang), trim]);
        items.push([orientedBox(3.3, 0.55, 0.7, ex, 4.3, ez, ang), trim]);
        { const dg = orientedBox(2.3, 3.0, 0.1, mx - nx * 0.02, 2.2, mz - nz * 0.02, ang); dg.userData.rep = 0.8; dg.userData.door = true; glassItems.push([dg, doorGlass]); }
      }
      // sloped fabric awning with valance
      if ((bi + i) % 3 === 0 && !loft) {
        const aw = Math.min(usable, 9), sgn = ccw ? 1 : -1;
        const ag = new THREE.BoxGeometry(1.7, 0.07, aw);
        ag.translate(sgn * 0.85, 0, 0); ag.rotateZ(-0.32 * sgn); ag.rotateY(ang); ag.translate(mx + nx * 0.1, 4.15, mz + nz * 0.1);
        const acol = awningCols[(bi + i) % awningCols.length];
        items.push([ag, acol]);
        items.push([orientedBox(aw, 0.28, 0.04, mx + nx * 1.72, 3.5, mz + nz * 1.72, ang), acol.clone().multiplyScalar(0.8)]);
      }
      // belt course separating base from upper floors + cornice near the top
      if (h > 8) items.push([orientedBox(len + 0.3, 0.42, 0.42, mx + nx * 0.18, 4.75, mz + nz * 0.18, ang), trim]);
      items.push([orientedBox(len + 0.4, 0.6, 0.55, mx + nx * 0.25, h - 0.9, mz + nz * 0.25, ang), trim]);
      items.push([orientedBox(len + 0.2, 0.25, 0.35, mx + nx * 0.15, h - 1.45, mz + nz * 0.15, ang), trim.clone().multiplyScalar(0.85)]);
      count++;
    }
    // rooftop penthouse / skylight on taller buildings
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    if (h > 24 && world && !b.holes) {
      const pw = 6 + (bi % 4), pd = 5 + (bi % 3);
      const pg = new THREE.BoxGeometry(pw, 3.2, pd);
      pg.translate(cx, h + 1.6, cz);
      items.push([pg, roofDetail]);
      const sky = new THREE.BoxGeometry(3, 0.5, 4);
      sky.translate(cx + pw * 0.9, h + 0.25, cz - pd * 0.8);
      items.push([sky, new THREE.Color(0x7fa3c4)]);
    }
    if (h > 12 && !b.holes) {
      const nch = h > 40 ? 3 : 1;
      for (let k = 0; k < nch; k++) chillers.push([cx - 5 + k * 3.4, h, cz + 4 + (bi % 2) * 1.5]);
      for (let k = 0; k < 3; k++) vents.push([cx + 3 - k * 2.2, h, cz - 3.5 - (k % 2)]);
      if (h > 60) antennas.push([cx + 1.5, h + 3.2, cz + 1, 8 + (bi % 3) * 6]);
    }
  }
  // rooftop mechanical: chillers with fan shrouds, vents, antennas / spires
  for (const [x, y, z] of chillers) {
    items.push([new THREE.BoxGeometry(2.8, 1.5, 1.9).translate(x, y + 0.75, z), new THREE.Color(0xa9adb1)]);
    for (const off of [-0.7, 0.7]) items.push([new THREE.CylinderGeometry(0.55, 0.55, 0.2, 14).translate(x + off, y + 1.6, z), new THREE.Color(0x2a2c2e)]);
  }
  for (const [x, y, z] of vents) {
    items.push([new THREE.CylinderGeometry(0.22, 0.22, 1.1, 8).translate(x, y + 0.55, z), new THREE.Color(0x8d9094)]);
    items.push([new THREE.CylinderGeometry(0.38, 0.3, 0.18, 8).translate(x, y + 1.15, z), new THREE.Color(0x6f7276)]);
  }
  for (const [x, y, z, ht] of antennas) {
    items.push([new THREE.CylinderGeometry(0.08, 0.16, ht, 6).translate(x, y + ht / 2, z), new THREE.Color(0x4a4c50)]);
    items.push([new THREE.BoxGeometry(1.2, 0.3, 1.2).translate(x, y + 0.15, z), new THREE.Color(0x5a5c60)]);
  }
  if (items.length) {
    const mesh = new THREE.Mesh(mergedColored(items), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.12 }));
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.2, emissive: 0xffc68a, emissiveIntensity: 0.0, envMapIntensity: 0.6 });
  if (glassItems.length) {
    // Pass 6: procedural storefront texture - display glass with warm interior hints, dark mullions, transom band, recessed doors
    const tex = storefrontTexture(false), glow = storefrontTexture(true);
    const merged = mergedStorefront(glassItems);
    glassMat.map = tex; glassMat.emissiveMap = glow; glassMat.emissive.set(0xffffff); glassMat.vertexColors = false;
    glassMat.roughness = 0.18; glassMat.metalness = 0.15;
    scene.add(new THREE.Mesh(merged, glassMat));
  }
  // beacon tips on antennas
  if (antennas.length) {
    const tip = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }), antennas.length);
    const m4 = new THREE.Matrix4();
    antennas.forEach(([x, y, z, ht], i) => { m4.makeTranslation(x, y + ht, z); tip.setMatrixAt(i, m4); });
    scene.add(tip);
  }
  // AO ground strip
  if (ao.pos.length) {
    const [cv, cg] = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 64; return [c, c.getContext('2d')]; })();
    const gr = cg.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#737373'); gr.addColorStop(1, '#000000');
    cg.fillStyle = gr; cg.fillRect(0, 0, 4, 64);
    const t = new THREE.CanvasTexture(cv);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ao.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(ao.uv.map((v, i) => (i % 2 ? 1 - v : v)), 2));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: t, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.renderOrder = 1;
    scene.add(m);
  }

  // ---------- Old Courthouse: portico columns on the east side (facing the Arch) ----------
  const och = data.buildings.find((b) => b.n === 'Old Courthouse');
  if (och) {
    const xs = och.p.map((p) => p[0]);
    const east = Math.max(...xs);
    const cz = och.p.reduce((s, p) => s + p[1], 0) / och.p.length;
    const stone = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.8 });
    const grp = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 12, 12), stone);
      col.position.set(east + 3.2, 6, cz - 10 + i * 4);
      grp.add(col);
    }
    const entab = new THREE.Mesh(new THREE.BoxGeometry(5, 2.2, 26), stone);
    entab.position.set(east + 2.4, 13, cz); grp.add(entab);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 13, 4.5, 3), stone);
    ped.rotation.z = Math.PI / 2; ped.rotation.y = Math.PI / 2; ped.scale.set(1, 0.4, 1);
    ped.position.set(east + 2.4, 16.2, cz); grp.add(ped);
    const steps = new THREE.Mesh(new THREE.BoxGeometry(4, 1.0, 26), stone);
    steps.position.set(east + 2.5, 0.5, cz); grp.add(steps);
    scene.add(grp);
  }

  // ---------- Arch: reflecting pools + grand stairs on the west (Old Courthouse) side ----------
  {
    // Pass 8: sky-reflective water
    const poolMat = new THREE.MeshStandardMaterial({ color: 0x6ea6c2, metalness: 0.9, roughness: 0.05, envMapIntensity: 1.8 });
    window.__poolMat8 = poolMat;
    const stone = new THREE.MeshStandardMaterial({ color: 0xd9d2c4, roughness: 0.9 });
    for (const s of [-1, 1]) {
      const pool = new THREE.Mesh(new THREE.BoxGeometry(46, 0.12, 12), poolMat);
      pool.position.set(-120, 0.08, 9 + s * 34);
      scene.add(pool);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(48, 0.25, 14), stone);
      rim.position.set(-120, 0.02, 9 + s * 34);
      scene.add(rim);
    }
    for (let i = 0; i < 6; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 60), stone);
      st.position.set(-160 - i * 3.2, 0.11 + i * 0.0 - i * 0.0, 9);
      st.position.y = 0.1 + (5 - i) * 0.18;
      scene.add(st);
    }
  }

  // ---------- Busch Stadium: tiered seating rim, scoreboard ----------
  const busch = data.buildings.find((b) => b.stadium && b.n === 'Busch Stadium');
  if (busch && busch.holes && busch.holes[0]) {
    const inner = busch.holes[0];
    const [cx, cz] = centroid(inner);
    const seatA = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.8, side: THREE.DoubleSide });
    const seatB = new THREE.MeshStandardMaterial({ color: 0x8e1a22, roughness: 0.8, side: THREE.DoubleSide });
    // sloped seating band between field edge and top of bowl: ring scaled outward
    const mkRing = (scale0, scale1, y0, y1, mat) => {
      const pos = [];
      const n = inner.length;
      for (let i = 0; i < n; i++) {
        const a = inner[i], b = inner[(i + 1) % n];
        const p0 = [cx + (a[0] - cx) * scale0, cz + (a[1] - cz) * scale0];
        const p1 = [cx + (b[0] - cx) * scale0, cz + (b[1] - cz) * scale0];
        const q0 = [cx + (a[0] - cx) * scale1, cz + (a[1] - cz) * scale1];
        const q1 = [cx + (b[0] - cx) * scale1, cz + (b[1] - cz) * scale1];
        pos.push(p0[0], y0, p0[1], q0[0], y1, q0[1], p1[0], y0, p1[1]);
        pos.push(p1[0], y0, p1[1], q0[0], y1, q0[1], q1[0], y1, q1[1]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return new THREE.Mesh(g, mat);
    };
    scene.add(mkRing(1.0, 1.18, 1.0, 12, seatA));
    scene.add(mkRing(1.2, 1.36, 14, 26, seatB));
    // scoreboard behind outfield (north-east side of field)
    const sb = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(34, 12, 1.5), new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0x1d3b2a, emissiveIntensity: 0.6 }));
    board.position.y = 22; sb.add(board);
    const txt = document.createElement('canvas'); txt.width = 512; txt.height = 180;
    const tg = txt.getContext('2d'); tg.fillStyle = '#0b1a12'; tg.fillRect(0, 0, 512, 180);
    tg.fillStyle = '#ffd34d'; tg.font = 'bold 64px Georgia'; tg.textAlign = 'center'; tg.fillText('CARDINALS', 256, 80);
    tg.fillStyle = '#ffffff'; tg.font = 'bold 44px monospace'; tg.fillText('STL  4   CHC  2', 256, 145);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(33, 11.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(txt) }));
    face.position.set(0, 22, 0.8); sb.add(face);
    // place near field edge opposite home plate: use north side of inner ring
    let best = inner[0];
    for (const p of inner) if (p[1] < best[1]) best = p;
    sb.position.set(best[0], 0, best[1] - 4);
    sb.rotation.y = Math.PI;
    scene.add(sb);
  }
  return { detailEdges: count, setNight(k) { glassMat.emissiveIntensity = k * 1.2; } };
}

// ---------- ambient pedestrians ----------
export function makePedestrians(scene, data, count = 26) {
  const peds = [];
  const sidewalks = data.roads.filter((r) => ['primary', 'secondary', 'tertiary', 'residential'].includes(r.k));
  const shirts = [0xc94c4c, 0x3d6fb4, 0xe0c04a, 0x4f8a5a, 0xd8d8d8, 0x7a4fa0, 0x333333];
  for (let i = 0; i < count && sidewalks.length; i++) {
    const r = sidewalks[Math.floor(Math.random() * sidewalks.length)];
    const k = Math.floor(Math.random() * (r.p.length - 1));
    const a = r.p[k], b = r.p[k + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    const side = Math.random() < 0.5 ? 1 : -1;
    const off = r.w / 2 + 1.4;
    const x = a[0] - dz * off * side, z = a[1] + dx * off * side;
    const g = new THREE.Group();
    // Pass 5: proportioned pedestrians; every 5th is an STLPD officer in navy with badge & cap
    const officer = i % 5 === 4;
    const shirt = new THREE.MeshStandardMaterial({ color: officer ? 0x1b2a4a : shirts[i % shirts.length], roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: [0xe0b090, 0xb07a55, 0x7a4f35, 0xf0c8a8][i % 4] });
    const pants = new THREE.MeshStandardMaterial({ color: officer ? 0x141d33 : [0x2b3a55, 0x3a3a3a, 0x5a4a3a][i % 3] });
    const shoeM = new THREE.MeshStandardMaterial({ color: officer ? 0x0b0b0b : [0x1a1a1a, 0x4a3322, 0xdddddd][i % 3], roughness: 0.6 });
    const hairM = new THREE.MeshStandardMaterial({ color: [0x1d140d, 0x3b2a1a, 0x6b4a2a, 0x8a8a8a][i % 4], roughness: 0.9 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 3, 10), shirt); torso.scale.set(1.25, 1, 0.8); torso.position.y = 1.16; g.add(torso);
    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.22), pants); hips.position.y = 0.86; g.add(hips);
    if (!officer) { const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.06, 8), shirt); collar.position.y = 1.47; g.add(collar); }
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.08, 8), skin); neck.position.y = 1.5; g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), skin); head.scale.set(0.92, 1.08, 1); head.position.y = 1.64; g.add(head);
    if (officer) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.13, 0.08, 14), new THREE.MeshStandardMaterial({ color: 0x111a30 })); cap.position.y = 1.77; g.add(cap);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 14, 1, false, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.3 })); brim.position.set(0, 1.735, 0); g.add(brim);
      const badge = new THREE.Mesh(new THREE.CircleGeometry(0.035, 6), new THREE.MeshStandardMaterial({ color: 0xd8dbe0, metalness: 0.9, roughness: 0.25 })); badge.position.set(-0.09, 1.3, -0.165); badge.rotation.y = Math.PI; g.add(badge);
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.24), new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.4 })); belt.position.y = 0.95; g.add(belt);
    } else if (i % 3 === 0) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: [0x222222, 0x8a2a2a, 0x2a4a8a][i % 3] })); cap.position.y = 1.68; g.add(cap);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.12), cap.material); brim.position.set(0, 1.68, -0.16); g.add(brim);
    } else {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.8), hairM); hair.position.y = 1.665; g.add(hair);
    }
    const legs = [];
    for (const sx of [-0.1, 0.1]) {
      const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.62, 2, 8), pants);
      l.geometry.translate(0, -0.37, 0); l.position.set(sx, 0.84, 0); g.add(l); legs.push(l);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.24), shoeM); shoe.position.set(0, -0.76, -0.04); l.add(shoe);
    }
    const arms = [];
    for (const sx of [-0.28, 0.28]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 2, 8), shirt);
      arm.geometry.translate(0, -0.26, 0); arm.position.set(sx, 1.4, 0); g.add(arm); arms.push(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin); hand.position.set(0, -0.52, 0); arm.add(hand);
    }
    g.position.set(x, 0, z);
    scene.add(g);
    peds.push({ mesh: g, road: r, seg: k, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, side, off, legs, arms, phase: Math.random() * 6, speed: 1.1 + Math.random() * 0.5 });
  }
  return peds;
}

export function updatePedestrians(peds, dt) {
  for (const p of peds) {
    const pts = p.road.p;
    let a = pts[p.seg], b = pts[p.seg + 1];
    if (!a || !b) { p.seg = 0; continue; }
    let len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    p.t += (p.dir * p.speed * dt) / len;
    if (p.t > 1) { p.t = 0; p.seg++; if (p.seg >= pts.length - 1) { p.seg = pts.length - 2; p.dir = -1; } }
    if (p.t < 0) { p.t = 1; p.seg--; if (p.seg < 0) { p.seg = 0; p.dir = 1; } }
    a = pts[p.seg]; b = pts[p.seg + 1];
    len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    const x = a[0] + (b[0] - a[0]) * p.t - dz * p.off * p.side;
    const z = a[1] + (b[1] - a[1]) * p.t + dx * p.off * p.side;
    p.mesh.position.set(x, 0, z);
    p.mesh.rotation.y = Math.atan2(dx * p.dir, dz * p.dir);
    p.phase += dt * 6;
    p.legs[0].rotation.x = Math.sin(p.phase) * 0.55; p.legs[1].rotation.x = -Math.sin(p.phase) * 0.55;
    p.arms[0].rotation.x = -Math.sin(p.phase) * 0.4; p.arms[1].rotation.x = Math.sin(p.phase) * 0.4;
  }
}
