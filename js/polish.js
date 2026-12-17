// Polish pass 1: landmark accents, streetlights, crosswalks.
import * as THREE from 'three';
import { pointInRing, ROAD_KINDS_MAJOR } from './world.js';

function merge(geoms) {
  const pos = [], nor = [], col = [];
  for (const [g0, color] of geoms) {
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
function box(w, h, d, x, y, z, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y, z); return g; }
function textTexture(text, fg = '#ffffff', bg = '#7a1f1a', w = 1024, h = 160) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#f2c14e'; g.lineWidth = 10; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg; g.font = `bold ${Math.floor(h * 0.58)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function addPolish(scene, data, world) {
  const solid = [];

  // ---------- Busch Stadium: light towers + sign ----------
  const busch = data.buildings.find((b) => b.stadium && b.n === 'Busch Stadium');
  if (busch) {
    const outer = busch.p;
    const cx = outer.reduce((s, p) => s + p[0], 0) / outer.length;
    const cz = outer.reduce((s, p) => s + p[1], 0) / outer.length;
    const steel = new THREE.MeshStandardMaterial({ color: 0x5d6166, metalness: 0.6, roughness: 0.5 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d8, emissiveIntensity: 1.2 });
    const n = outer.length;
    const picks = [0.05, 0.22, 0.4, 0.58, 0.76, 0.9];
    for (const f of picks) {
      const p = outer[Math.floor(f * n)];
      const dx = cx - p[0], dz = cz - p[1];
      const l = Math.hypot(dx, dz) || 1;
      const x = p[0] - (dx / l) * 6, z = p[1] - (dz / l) * 6; // just outside the bowl
      const tower = new THREE.Group();
      for (const [ox, oz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 46, 6), steel);
        leg.position.set(ox * 0.6, 23, oz * 0.6);
        leg.rotation.z = -ox * 0.012; leg.rotation.x = oz * 0.012;
        tower.add(leg);
      }
      const bank = new THREE.Mesh(new THREE.BoxGeometry(11, 5, 1.2), steel);
      bank.position.y = 47;
      tower.add(bank);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 0.3), lampMat);
        lamp.position.set(-4.5 + c * 1.5, 45.3 + r * 1.6, 0.7);
        tower.add(lamp);
      }
      tower.position.set(x, 0, z);
      tower.rotation.y = Math.atan2(dx, dz);
      scene.add(tower);
    }
    // "BUSCH STADIUM" sign on the north (Clark Ave) face: find the outer edge closest to Clark Ave (~ z 100)
    let bestEdge = null;
    for (let i = 0; i < n; i++) {
      const a = outer[i], b = outer[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 25) continue;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const d = Math.hypot(mx + 700, mz - 110);
      if (!bestEdge || d < bestEdge.d) bestEdge = { a, b, mx, mz, len, d };
    }
    if (bestEdge) {
      const { a, b, mx, mz } = bestEdge;
      let nx = -(b[1] - a[1]), nz = b[0] - a[0];
      const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
      if ((mx + nx - cx) ** 2 + (mz + nz - cz) ** 2 < (mx - nx - cx) ** 2 + (mz - nz - cz) ** 2) { nx = -nx; nz = -nz; }
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(46, 7), new THREE.MeshStandardMaterial({ map: textTexture('BUSCH STADIUM'), roughness: 0.6 }));
      sign.position.set(mx + nx * 0.6, 24, mz + nz * 0.6);
      sign.rotation.y = Math.atan2(nx, nz);
      scene.add(sign);
      const back = new THREE.Mesh(new THREE.BoxGeometry(47, 8, 0.5), new THREE.MeshStandardMaterial({ color: 0x4a1410 }));
      back.position.set(mx + nx * 0.3, 24, mz + nz * 0.3);
      back.rotation.y = Math.atan2(nx, nz);
      scene.add(back);
    }
  }

  // ---------- Old Courthouse dome ----------
  const och = data.buildings.find((b) => b.n === 'Old Courthouse');
  if (och) {
    const cx = och.p.reduce((s, p) => s + p[0], 0) / och.p.length;
    const cz = och.p.reduce((s, p) => s + p[1], 0) / och.p.length;
    const base = och.h || 19.5;
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xe3dccb, roughness: 0.8 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x5f6b66, metalness: 0.35, roughness: 0.55 });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(11, 11.5, 9, 24), stone); drum.position.y = base + 4.5; g.add(drum);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 8, 8), stone);
      col.position.set(Math.cos(a) * 12.4, base + 4, Math.sin(a) * 12.4); g.add(col);
    }
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(13.2, 13.2, 1.2, 24), stone); ring.position.y = base + 8.6; g.add(ring);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10.5, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    dome.scale.y = 0.95; dome.position.y = base + 9.2; g.add(dome);
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 5, 12), stone); lantern.position.y = base + 21; g.add(lantern);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); cap.position.y = base + 23.5; g.add(cap);
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3, 6), new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.8, roughness: 0.3 })); finial.position.y = base + 27; g.add(finial);
    g.position.set(cx, 0, cz);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(g);
  }

  // ---------- Arch plaza walkways ----------
  if (data.arch_grounds) {
    // radial paved walks from the Arch toward the Old Courthouse (west) and along the north-south axis
    const walks = [];
    const pave = new THREE.MeshStandardMaterial({ color: 0xd8cfc0, roughness: 0.95 });
    const mk = (x0, z0, x1, z1, w) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), pave);
      m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(x1 - x0, z1 - z0);
      m.position.set((x0 + x1) / 2, 0.035, (z0 + z1) / 2);
      m.receiveShadow = true;
      scene.add(m);
    };
    mk(-150, -34, -16.8, 9, 9);
    mk(-16.8, 9, -60, 150, 6);
    mk(-16.8, 9, 30, -130, 6);
    const plaza = new THREE.Mesh(new THREE.RingGeometry(20, 30, 40), pave);
    plaza.rotation.x = -Math.PI / 2; plaza.position.set(-16.8, 0.03, 9); scene.add(plaza);
  }

  // ---------- Eads Bridge accents ----------
  const eads = data.roads.filter((r) => (r.n || '') === 'Eads Bridge');
  if (eads.length) {
    const pts = [];
    eads.forEach((r) => r.p.forEach((p) => pts.push(p)));
    pts.sort((a, b) => a[0] - b[0]);
    const a = pts[0], b = pts[pts.length - 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const steel = 0x6e6258;
    const parts = [];
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    const nx = -uz, nz = ux;
    // deck + side trusses
    parts.push([box(16, 1.6, len, (a[0] + b[0]) / 2, 7, (a[1] + b[1]) / 2, ang), new THREE.Color(0x55504a)]);
    for (const s of [-7.5, 7.5]) {
      parts.push([box(0.6, 1.0, len, (a[0] + b[0]) / 2 + nx * s, 12.5, (a[1] + b[1]) / 2 + nz * s, ang), new THREE.Color(steel)]);
      const nv = Math.floor(len / 12);
      for (let i = 0; i <= nv; i++) {
        const t = i / nv;
        parts.push([box(0.5, 5, 0.5, a[0] + ux * len * t + nx * s, 10, a[1] + uz * len * t + nz * s), new THREE.Color(steel)]);
      }
    }
    // three steel arches beneath the deck
    for (let k = 0; k < 3; k++) {
      const t0 = 0.08 + k * 0.29, t1 = t0 + 0.25;
      const segs = 14;
      for (const s of [-6.5, 6.5]) {
        for (let i = 0; i < segs; i++) {
          const f = (j) => {
            const t = t0 + (t1 - t0) * j;
            const y = 6.2 - Math.sin(Math.PI * j) * 0 - (1 - Math.sin(Math.PI * j)) * 0; // placeholder
            return t;
          };
          const j0 = i / segs, j1 = (i + 1) / segs;
          const y0 = 6.4 - 6.0 * Math.sin(Math.PI * j0) * 0 - 0;
          const arc = (j) => 6.4 - 6.2 * (1 - Math.sin(Math.PI * j)) * 0 + 0;
          const yy = (j) => 0.2 + 6.0 * Math.sin(Math.PI * j);
          const p0 = [a[0] + ux * len * (t0 + (t1 - t0) * j0) + nx * s, yy(j0), a[1] + uz * len * (t0 + (t1 - t0) * j0) + nz * s];
          const p1 = [a[0] + ux * len * (t0 + (t1 - t0) * j1) + nx * s, yy(j1), a[1] + uz * len * (t0 + (t1 - t0) * j1) + nz * s];
          const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
          const g = new THREE.BoxGeometry(0.9, 0.9, segLen * 1.05);
          const dir = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
          g.applyQuaternion(q);
          g.translate((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2);
          parts.push([g, new THREE.Color(steel)]);
        }
      }
    }
    // piers
    for (const t of [0.08, 0.37, 0.66, 0.95]) {
      parts.push([box(18, 8, 6, a[0] + ux * len * t, 3.5, a[1] + uz * len * t, ang), new THREE.Color(0xb5ab9a)]);
    }
    const m = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.3 }));
    m.castShadow = true;
    scene.add(m);
    void walksSafe();
  }

  // ---------- Streetlights along main roads (instanced) ----------
  const lampPts = [];
  for (const r of data.roads) {
    if (!['primary', 'secondary', 'tertiary', 'residential'].includes(r.k)) continue;
    let carry = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.1) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      let s = 18 - carry;
      let sideFlip = 1;
      while (s < len) {
        const off = (r.w / 2 + 1.6) * sideFlip;
        const x = ax + dx * s - dz * off, z = az + dz * s + dx * off;
        if (!world.inAnyBuilding(x, z) && !lampPts.some((p) => Math.hypot(p[0] - x, p[1] - z) < 14)) lampPts.push([x, z, Math.atan2(-dz * sideFlip, dx * sideFlip)]);
        sideFlip *= -1;
        s += 36;
      }
      carry = (len - (s - 36)) % 36;
    }
  }
  if (lampPts.length) {
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.18, 8, 6); poleGeo.translate(0, 4, 0);
    const armGeo = new THREE.BoxGeometry(0.12, 0.12, 2.2); armGeo.translate(0, 7.9, 1.0);
    const headGeo = new THREE.BoxGeometry(0.5, 0.22, 0.9); headGeo.translate(0, 7.75, 2.0);
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.5, roughness: 0.5 });
    const poles = new THREE.InstancedMesh(poleGeo, dark, lampPts.length);
    const arms = new THREE.InstancedMesh(armGeo, dark, lampPts.length);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffd98a, emissiveIntensity: 0.9 }), lampPts.length);
    const m4 = new THREE.Matrix4();
    lampPts.forEach(([x, z, ry], i) => { m4.makeRotationY(ry); m4.setPosition(x, 0, z); poles.setMatrixAt(i, m4); arms.setMatrixAt(i, m4); heads.setMatrixAt(i, m4); });
    poles.castShadow = true;
    scene.add(poles, arms, heads);
  }

  // ---------- Crosswalks at major intersections ----------
  const major = data.roads.filter((r) => ROAD_KINDS_MAJOR.has(r.k) && r.k !== 'motorway' && r.k !== 'motorway_link');
  const nodes = new Map();
  major.forEach((r, ri) => {
    for (const idx of [0, r.p.length - 1]) {
      const p = r.p[idx];
      const key = `${Math.round(p[0] / 3)},${Math.round(p[1] / 3)}`;
      if (!nodes.has(key)) nodes.set(key, { p, roads: new Set(), ends: [] });
      const nd = nodes.get(key); nd.roads.add(ri); nd.ends.push({ r, idx });
    }
  });
  const stripes = [];
  let cw = 0;
  // Pass 6: one set of crosswalks per intersection; skip nodes within 14 m of an intersection that already has crosswalks
  const placedCW = [];
  const placedCWCenters = [];
  for (const nd of nodes.values()) {
    if (nd.roads.size < 2) continue;
    if (placedCW.some((q) => Math.hypot(q[0] - nd.p[0], q[1] - nd.p[1]) < 14)) continue;
    placedCW.push(nd.p);
    cw++;
    for (const { r, idx } of nd.ends) {
      const p = r.p[idx];
      const q = idx === 0 ? r.p[1] : r.p[r.p.length - 2];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
      const back = Math.min(r.w * 0.9 + 4, len * 0.5);
      const cxp = p[0] + dx * back, czp = p[1] + dz * back;
      // Pass 6: skip a crosswalk that lands on top of one already drawn (duplicate parallel road ends)
      if (placedCWCenters.some((q) => Math.hypot(q[0] - cxp, q[1] - czp) < 8)) continue;
      placedCWCenters.push([cxp, czp]);
      const nStripes = Math.max(4, Math.floor(r.w / 1.3));
      for (let s = 0; s < nStripes; s++) {
        const off = -r.w / 2 + 0.7 + s * ((r.w - 1.4) / Math.max(1, nStripes - 1));
        const g = new THREE.PlaneGeometry(0.55, 3.2);
        g.rotateX(-Math.PI / 2);
        g.rotateY(Math.atan2(dx, dz));
        g.translate(cxp - dz * off, 0.115, czp + dx * off);
        stripes.push(g);
      }
    }
  }
  if (stripes.length) {
    const merged = merge(stripes.map((g) => [g, new THREE.Color(1, 1, 1)]));
    const m = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color: 0xf1efe8 }));
    scene.add(m);
  }
  return { lamps: lampPts.length, lampPts, crosswalks: cw };
}
function walksSafe() {}
