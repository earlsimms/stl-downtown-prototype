// Builds the 3D downtown St. Louis scene from baked OpenStreetMap data.
import * as THREE from 'three';

export const ROAD_KINDS_MAJOR = new Set(['motorway', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'trunk']);

// ---------- geometry helpers ----------
export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx, cz = az + t * dz;
  return { d: Math.hypot(px - cx, pz - cz), cx, cz, t };
}
function ringArea(r) {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
function bboxOf(rings) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of rings) for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
  return { x0, z0, x1, z1 };
}

// Shape coords: (x, -z). After rotateX(-PI/2) shape-y maps to +z.
function shapeFrom(ring, holes) {
  const s = new THREE.Shape();
  ring.forEach((p, i) => (i ? s.lineTo(p[0], -p[1]) : s.moveTo(p[0], -p[1])));
  s.closePath();
  for (const h of holes || []) {
    if (h.length < 3) continue;
    const path = new THREE.Path();
    h.forEach((p, i) => (i ? path.lineTo(p[0], -p[1]) : path.moveTo(p[0], -p[1])));
    path.closePath();
    s.holes.push(path);
  }
  return s;
}
function flatGeometry(ring, holes, y) {
  const g = new THREE.ShapeGeometry(shapeFrom(ring, holes));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

// Merge a list of BufferGeometries (position, normal, optional color/uv) into one.
function mergeGeoms(geoms, withColor = false) {
  const pos = [], nor = [], col = [], uv = [];
  for (const g of geoms) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(ng.attributes.position.array);
    nor.push(ng.attributes.normal.array);
    if (ng.attributes.uv) uv.push(ng.attributes.uv.array);
    if (withColor) {
      if (ng.attributes.color) col.push(ng.attributes.color.array);
      else col.push(new Float32Array(ng.attributes.position.count * 3).fill(1));
    }
    if (ng !== g) ng.dispose();
  }
  const cat = (arrs) => {
    let n = 0; for (const a of arrs) n += a.length;
    const out = new Float32Array(n); let o = 0;
    for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  };
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3));
  m.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3));
  if (uv.length === geoms.length && geoms.length) m.setAttribute('uv', new THREE.BufferAttribute(cat(uv), 2));
  if (withColor) m.setAttribute('color', new THREE.BufferAttribute(cat(col), 3));
  return m;
}
function paint(geom, color) {
  const n = geom.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
  geom.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geom;
}

// Ribbon along a polyline.
function ribbon(pts, width, y, out) {
  const hw = width / 2;
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    // miter-ish: average of adjacent segment normals is approximated by using the chord; fine for OSM
    left.push([p[0] - dz * hw, p[1] + dx * hw]);
    right.push([p[0] + dz * hw, p[1] - dx * hw]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = left[i], b = right[i], c = left[i + 1], d = right[i + 1];
    out.pos.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]);
    out.pos.push(b[0], y, b[1], d[0], y, d[1], c[0], y, c[1]);
    out.idx += 6;
  }
  // round joints
  for (let i = 1; i < pts.length - 1; i++) disk(pts[i][0], pts[i][1], hw, y, out);
}
function disk(x, z, r, y, out, seg = 10) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    out.pos.push(x, y, z, x + Math.cos(a1) * r, y, z + Math.sin(a1) * r, x + Math.cos(a0) * r, y, z + Math.sin(a0) * r);
  }
}
function dashedCenter(pts, y, out, dash = 3, gap = 4, w = 0.18) {
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    let s = -carry;
    while (s < len) {
      const s0 = Math.max(0, s), s1 = Math.min(len, s + dash);
      if (s1 > s0) {
        const p0 = [ax + dx * s0, az + dz * s0], p1 = [ax + dx * s1, az + dz * s1];
        const nx = -dz * w, nz = dx * w;
        out.pos.push(p0[0] + nx, y, p0[1] + nz, p0[0] - nx, y, p0[1] - nz, p1[0] + nx, y, p1[1] + nz);
        out.pos.push(p0[0] - nx, y, p0[1] - nz, p1[0] - nx, y, p1[1] - nz, p1[0] + nx, y, p1[1] + nz);
      }
      s += dash + gap;
    }
    carry = (len - s + dash + gap) % (dash + gap);
    if (carry > dash) carry = 0;
  }
}
function geomFromPos(out) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- textures ----------
function facadeTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#d9d4cc'; g.fillRect(0, 0, 512, 512);
  // brick / stone coursing
  g.fillStyle = 'rgba(90,70,60,0.16)';
  for (let y = 0; y < 512; y += 8) { g.fillRect(0, y, 512, 1); for (let x = ((y / 8) % 2) * 8; x < 512; x += 16) g.fillRect(x, y, 1, 8); }
  const cols = 4, rows = 4, cw = 128, rh = 128;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const grd = g.createLinearGradient(0, y * rh + 14, 0, y * rh + 52);
    const tint = 0.8 + Math.random() * 0.35;
    grd.addColorStop(0, `rgb(${Math.floor(70 * tint)},${Math.floor(95 * tint)},${Math.floor(120 * tint)})`);
    grd.addColorStop(1, `rgb(${Math.floor(30 * tint)},${Math.floor(42 * tint)},${Math.floor(60 * tint)})`);
    g.fillStyle = grd;
    g.fillRect(x * cw + 24, y * rh + 28, 80, 76);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(x * cw + 24, y * rh + 28, 80, 6);
    g.fillStyle = 'rgba(240,235,225,0.55)'; g.fillRect(x * cw + 20, y * rh + 104, 88, 6); // sill
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function skyTexture(mode = 'day') {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0.0, '#3d6fb4');
  grd.addColorStop(0.42, '#8fb3d9');
  grd.addColorStop(0.5, '#f3cfa2');
  grd.addColorStop(0.56, '#f6b27a');
  grd.addColorStop(0.7, '#e8a98a');
  grd.addColorStop(1.0, '#c9a08f');
  g.fillStyle = grd; g.fillRect(0, 0, 16, 512);
  if (mode === 'sunset') {
    const s2 = g.createLinearGradient(0, 0, 0, 512);
    s2.addColorStop(0.0, '#2b3f7a'); s2.addColorStop(0.4, '#8a5a9a'); s2.addColorStop(0.52, '#f08a5a');
    s2.addColorStop(0.6, '#ffb36b'); s2.addColorStop(1.0, '#c97a6a');
    g.fillStyle = s2; g.fillRect(0, 0, 16, 512);
  } else if (mode === 'night') {
    const s3 = g.createLinearGradient(0, 0, 0, 512);
    s3.addColorStop(0.0, '#03061a'); s3.addColorStop(0.45, '#0a1230'); s3.addColorStop(0.55, '#1c2340'); s3.addColorStop(1.0, '#2a2636');
    g.fillStyle = s3; g.fillRect(0, 0, 16, 512);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export { skyTexture };

// ---------- Gateway Arch ----------
// Centroid curve (feet): y = -68.7672 cosh(0.0100333 x) + 693.8597, |x| <= 299.2239
// Equilateral-triangle cross-section: 54 ft sides at the base, 17 ft at the top.
export function buildArch() {
  const FT = 0.3048;
  const group = new THREE.Group();
  const N = 96;
  const positions = [], normals = [], uvs = [], indices = [];
  const centroid = (xf) => -68.7672 * Math.cosh(0.0100333 * xf) + 693.8597;
  const XMAX = 299.2239;
  let vcount = 0;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const xf = -XMAX + (2 * XMAX * i) / N;
    const yc = centroid(xf);
    const yc0 = centroid(0);
    const s = Math.abs(xf) / XMAX; // 0 top .. 1 base
    const side = 17 + (54 - 17) * Math.pow(s, 1.35);
    // tangent angle
    const slope = -68.7672 * 0.0100333 * Math.sinh(0.0100333 * xf);
    const ang = Math.atan2(slope, 1);
    const tx = Math.cos(ang), ty = Math.sin(ang); // tangent in (x, y)
    const nx = -ty, ny = tx; // normal in plane
    const R = side / Math.sqrt(3); // centroid to vertex
    const h = (side * Math.sqrt(3)) / 2;
    const cx = xf, cy = yc;
    // triangle vertices in plane coords (u along arch axis, v up), apex pointing outward-up
    const verts = [];
    // apex (top vertex) along +normal (upward side), base vertices
    const apex = [cx + nx * R * Math.sign(ny || 1) * 0 + 0, cy];
    // Place apex upward: normal direction pointing up is (nx, ny) with ny>0
    const upx = ny >= 0 ? nx : -nx, upy = Math.abs(ny);
    verts.push([cx + upx * R, cy + upy * R]);
    const px = -upy, py = upx; // perpendicular to up
    verts.push([cx - upx * (h - R) + px * side / 2, cy - upy * (h - R) + py * side / 2]);
    verts.push([cx - upx * (h - R) - px * side / 2, cy - upy * (h - R) - py * side / 2]);
    rings.push({ verts, cx, cy });
  }
  // depth (across the arch plane) equals side length; extrude triangle along z (perpendicular)
  const pos = [];
  const faces = [];
  // For each ring we have 3 planar points. Create 6 vertices (front/back in the "across" direction)?
  // The triangle cross-section is perpendicular to the centroid tangent; its plane contains the across-arch direction.
  // Simpler: triangle in plane (along-axis, vertical) won't give thickness. Build prism: the cross-section is an equilateral
  // triangle whose plane is normal to the tangent, spanning across the arch thickness and radial direction.
  // So vertices: radial offsets in the (along, up) plane, and offsets across (z).
  const sections = [];
  for (let i = 0; i <= N; i++) {
    const xf = -XMAX + (2 * XMAX * i) / N;
    const yc = centroid(xf);
    const s = Math.abs(xf) / XMAX;
    const side = (17 + (54 - 17) * Math.pow(s, 1.2)) * FT;
    const slope = -68.7672 * 0.0100333 * Math.sinh(0.0100333 * xf);
    const ang = Math.atan2(slope, 1);
    // normal pointing outward (away from inside of arch): for the upper side
    let nx = -Math.sin(ang), ny = Math.cos(ang);
    // ensure normal points away from arch interior: interior is toward x=0 and downward. Use outward = away from center.
    // Up component positive means outward near top; near legs tangent is steep so normal points outward horizontally.
    const cx = xf * FT, cy = yc * FT;
    const R = side / Math.sqrt(3);
    const hh = (side * Math.sqrt(3)) / 2;
    // triangle: outer apex at +R along normal, inner base edge at -(hh-R)
    const tri = [];
    tri.push({ r: R, q: 0 });
    tri.push({ r: -(hh - R), q: side / 2 });
    tri.push({ r: -(hh - R), q: -side / 2 });
    sections.push(tri.map((t) => new THREE.Vector3(cx + nx * t.r, cy + ny * t.r, t.q)));
  }
  // shift so base sits on ground: minimum y
  let minY = Infinity;
  for (const s of sections) for (const v of s) minY = Math.min(minY, v.y);
  for (const s of sections) for (const v of s) v.y -= minY;
  const P = [], Nn = [], idx = [];
  for (let i = 0; i < N; i++) {
    const a = sections[i], b = sections[i + 1];
    for (let k = 0; k < 3; k++) {
      const k2 = (k + 1) % 3;
      const quad = [a[k], a[k2], b[k2], b[k]];
      const base = P.length / 3;
      const nrm = new THREE.Vector3().subVectors(quad[1], quad[0]).cross(new THREE.Vector3().subVectors(quad[3], quad[0])).normalize();
      // orient outward from section centroid
      const cen = new THREE.Vector3().add(a[0]).add(a[1]).add(a[2]).divideScalar(3);
      const mid = new THREE.Vector3().add(quad[0]).add(quad[2]).multiplyScalar(0.5);
      if (nrm.dot(mid.sub(cen)) < 0) nrm.negate();
      for (const q of quad) { P.push(q.x, q.y, q.z); Nn.push(nrm.x, nrm.y, nrm.z); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setIndex(idx);
  // end caps
  const mat = new THREE.MeshStandardMaterial({ color: 0xeef2f5, metalness: 1.0, roughness: 0.12, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  group.add(mesh);
  group.userData.sections = sections;
  return group;
}

// ---------- main builder ----------
export function buildWorld(scene, data) {
  const colliders = []; // {rings:[outer,...holes], bbox, h, mh}
  const blockers = []; // for bullets / LOS, same as colliders

  // Sky
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3500, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture('day'), side: THREE.BackSide, fog: false, depthWrite: false })
  );
  scene.add(sky);
  scene.fog = new THREE.Fog(0xe9bfa0, 350, 1900);

  // Environment for metal reflections
  const pmrem = null;

  // Lighting: late afternoon sun from the west
  const hemi = new THREE.HemisphereLight(0xbfd6ff, 0x8a7a66, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd2a1, 2.4);
  sun.position.set(-420, 330, 160);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -260; sc.right = 260; sc.top = 260; sc.bottom = -260; sc.near = 50; sc.far = 1400;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.6;
  scene.add(sun);
  scene.add(sun.target);

  // Ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  scene.add(ground);

  // Water
  const waterGeoms = [];
  for (const w of data.water) {
    if (w.p.length < 3) continue;
    waterGeoms.push(flatGeometry(w.p, w.holes, w.river ? -0.6 : 0.02));
  }
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x3d6f86, roughness: 0.18, metalness: 0.55, transparent: true, opacity: 0.92 });
  waterMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = { value: 0 };
    waterMat.userData.shader = sh;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; uniform float uTime;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n
        float wv = sin(vWPos.x * 0.09 + uTime * 1.1) * sin(vWPos.z * 0.07 - uTime * 0.8) + 0.5 * sin((vWPos.x + vWPos.z) * 0.21 + uTime * 1.7);
        diffuseColor.rgb *= 0.9 + 0.12 * wv;
        diffuseColor.rgb += vec3(0.25, 0.18, 0.08) * smoothstep(0.9, 1.5, wv);`);
  };
  if (waterGeoms.length) {
    const water = new THREE.Mesh(mergeGeoms(waterGeoms), waterMat);
    scene.add(water);
  }

  // Parks
  const parkGeoms = [];
  const parkGreen = new THREE.Color(0x6f9a4e), garden = new THREE.Color(0x7da657), grass = new THREE.Color(0x86a85c);
  for (const p of data.parks) {
    if (p.p.length < 3) continue;
    const g = flatGeometry(p.p, p.holes, 0.01);
    paint(g, p.k === 'garden' ? garden : p.k === 'grass' ? grass : parkGreen);
    parkGeoms.push(g);
  }
  if (data.arch_grounds) {
    const g = flatGeometry(data.arch_grounds, null, 0.015);
    paint(g, new THREE.Color(0x6d9a4a));
    parkGeoms.push(g);
  }
  if (parkGeoms.length) {
    const parks = new THREE.Mesh(mergeGeoms(parkGeoms, true), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    parks.receiveShadow = true;
    scene.add(parks);
  }

  // Roads: sidewalks, asphalt, markings
  const side = { pos: [] }, asphalt = { pos: [] }, marks = { pos: [] }, hwy = { pos: [] };
  for (const r of data.roads) {
    const ped = r.k === 'pedestrian';
    if (!ped) ribbon(r.p, r.w + 4.2, 0.06, side);
    ribbon(r.p, r.w, ped ? 0.08 : 0.09, ped ? side : asphalt);
    if (ROAD_KINDS_MAJOR.has(r.k) && r.w >= 8) dashedCenter(r.p, 0.1, marks);
  }
  const sideMesh = new THREE.Mesh(geomFromPos(side), new THREE.MeshStandardMaterial({ color: 0xdcd5c8, roughness: 0.95, side: THREE.DoubleSide }));
  sideMesh.receiveShadow = true;
  scene.add(sideMesh);
  const roadMesh = new THREE.Mesh(geomFromPos(asphalt), new THREE.MeshStandardMaterial({ color: 0x34363b, roughness: 0.9, side: THREE.DoubleSide }));
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);
  const markMesh = new THREE.Mesh(geomFromPos(marks), new THREE.MeshBasicMaterial({ color: 0xe8c95a, side: THREE.DoubleSide }));
  scene.add(markMesh);

  // Buildings
  const bGeoms = [];
  const BRICK = [0x9c4a36, 0x8a3f2e, 0xa8553d, 0x7d3b2c, 0xb0614a];
  const LIMESTONE = [0xd9ccb2, 0xcfc2a8, 0xe0d5bf, 0xc6b89c];
  const GLASS = [0x4f6f8f, 0x3f6180, 0x5b7f9c, 0x466a86, 0x6b8aa3];
  const CONCRETE = [0xa9a49b, 0xb8b2a6, 0x9a968e, 0xc2bcb0];
  const MIDRISE = [0xb9a58c, 0xa8927a, 0xc4b096, 0x8f8276];
  const styleOf = [];
  const roofItems = [];
  const brick = new THREE.Color(0x9c4634);
  let bi = 0;
  for (const b of data.buildings) {
    if (b.p.length < 3) continue;
    const h = b.h || 15;
    const mh = b.mh || 0;
    const shape = shapeFrom(b.p, b.holes);
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(2, h - mh), bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, mh, 0);
    let col;
    if (b.stadium) col = brick.clone();
    else if (b.c && /^#[0-9a-f]{6}$/i.test(b.c)) col = new THREE.Color(b.c);
    else {
      const pick = (arr) => new THREE.Color(arr[(bi * 7 + Math.floor(h * 3)) % arr.length]);
      if (h >= 75) col = pick(GLASS);
      else if (h >= 42) col = pick(bi % 3 === 0 ? GLASS : MIDRISE);
      else if (b.t === 'apartments' || b.t === 'residential' || bi % 3 === 0) col = pick(BRICK);
      else if (bi % 3 === 1) col = pick(LIMESTONE);
      else col = pick(CONCRETE);
      styleOf.push(h >= 42 && (h >= 75 || bi % 3 === 0) ? 'glass' : 'masonry');
    }
    // slightly vary brightness
    col.offsetHSL(0, 0, ((bi * 13) % 10) / 100 - 0.05);
    paint(g, col);
    bGeoms.push(g);
    if (!b.stadium && mh === 0) {
      // rooftop parapet ring + AC boxes
      const ring = b.p;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], c2 = ring[(i + 1) % ring.length];
        const len = Math.hypot(c2[0] - a[0], c2[1] - a[1]);
        if (len < 1) continue;
        const pg = new THREE.BoxGeometry(0.45, 1.1, len);
        pg.rotateY(Math.atan2(c2[0] - a[0], c2[1] - a[1]));
        pg.translate((a[0] + c2[0]) / 2, h + 0.55, (a[1] + c2[1]) / 2);
        paint(pg, col.clone().multiplyScalar(0.82));
        bGeoms.push(pg);
      }
      const cx = ring.reduce((q, p) => q + p[0], 0) / ring.length, cz = ring.reduce((q, p) => q + p[1], 0) / ring.length;
      if (pointInRing(cx, cz, ring) && !(b.holes || []).some((hh) => pointInRing(cx, cz, hh))) {
        const n = h > 40 ? 3 : 1 + (bi % 2);
        for (let k = 0; k < n; k++) roofItems.push([cx + (k - (n - 1) / 2) * 4.5, h, cz + ((bi + k) % 3 - 1) * 3, 2.4 + ((bi + k) % 3) * 0.6]);
      }
    }
    const rings = [b.p, ...(b.holes || [])];
    const c = { rings, outer: b.p, holes: b.holes || [], bbox: bboxOf([b.p]), h, mh, stadium: !!b.stadium, name: b.n };
    colliders.push(c);
    bi++;
  }
  const facade = facadeTexture();
  const bMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.08 });
  // glass towers: reflective blue windows; masonry: punched windows
  bMat.onBeforeCompile = (sh) => {
    sh.uniforms.uFacade = { value: facade };
    sh.uniforms.uNight = { value: 0 };
    bMat.userData.shader = sh;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform sampler2D uFacade; uniform float uNight;')
      .replace('#include <map_fragment>', `#include <map_fragment>\n
        float wallness = 1.0 - smoothstep(0.45, 0.7, abs(vWNrm.y));
        float along = abs(vWNrm.x) > abs(vWNrm.z) ? vWPos.z : vWPos.x;
        float isGlass = smoothstep(0.02, 0.12, diffuseColor.b - diffuseColor.r);
        vec2 fuv = vec2(along / 13.0, vWPos.y / 14.4);
        vec2 guv = vec2(along / 7.0, vWPos.y / 7.6);
        vec3 fac = texture2D(uFacade, fuv).rgb;
        float gx = step(0.08, fract(guv.x)) * step(fract(guv.x), 0.92);
        float gy = step(0.12, fract(guv.y)) * step(fract(guv.y), 0.86);
        vec3 glassCol = mix(diffuseColor.rgb * 0.55, vec3(0.55, 0.72, 0.9), 0.35 + 0.25 * fract(guv.y)) * (0.55 + 0.45 * gx * gy);
        glassCol += vec3(0.25, 0.18, 0.1) * (1.0 - gy) * 0.0;
        vec3 wallCol = diffuseColor.rgb * mix(vec3(1.0), fac * 1.08, 0.85);
        vec3 chosen = mix(wallCol, glassCol, isGlass);
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.92, chosen, wallness);
      `);
  };
  const prevCompile = bMat.onBeforeCompile;
  bMat.onBeforeCompile = (sh, r) => {
    prevCompile(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>

        {
          float wn = 1.0 - smoothstep(0.45, 0.7, abs(vWNrm.y));
          float al = abs(vWNrm.x) > abs(vWNrm.z) ? vWPos.z : vWPos.x;
          float glassB = smoothstep(0.02, 0.12, vColor.b - vColor.r);
          vec2 cuv = mix(vec2(al / 13.0 * 4.0, vWPos.y / 14.4 * 4.0), vec2(al / 7.0, vWPos.y / 7.6), glassB);
          vec2 cell = floor(cuv);
          float hsh = fract(sin(dot(cell, vec2(12.9898, 78.233)) + floor(vWPos.x + vWPos.z) * 0.37) * 43758.5453);
          float inWin = mix(step(0.18, fract(cuv.x)) * step(fract(cuv.x), 0.82) * step(0.22, fract(cuv.y)) * step(fract(cuv.y), 0.78),
                            step(0.08, fract(cuv.x)) * step(fract(cuv.x), 0.92) * step(0.12, fract(cuv.y)) * step(fract(cuv.y), 0.86), glassB);
          float lit = step(mix(0.55, 0.35, glassB), hsh);
          vec3 warm = mix(vec3(1.0, 0.82, 0.5), vec3(0.65, 0.8, 1.0), step(0.8, hsh));
          totalEmissiveRadiance += warm * wn * inWin * lit * uNight * 1.6;
        }`);
  };
  const buildings = new THREE.Mesh(mergeGeoms(bGeoms, true), bMat);
  if (roofItems.length) {
    const acGeo = new THREE.BoxGeometry(1, 1, 1);
    const ac = new THREE.InstancedMesh(acGeo, new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.6, metalness: 0.3 }), roofItems.length);
    const mm = new THREE.Matrix4();
    roofItems.forEach(([x, y, z, w], i) => { mm.makeScale(w, 1.6, w * 0.8); mm.setPosition(x, y + 0.8, z); ac.setMatrixAt(i, mm); });
    ac.castShadow = true;
    scene.add(ac);
  }
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  scene.add(buildings);

  // Busch Stadium field
  const busch = data.buildings.find((b) => b.stadium && b.n === 'Busch Stadium');
  if (busch) {
    const inner = (busch.holes && busch.holes[0]) || null;
    if (inner) {
      const field = new THREE.Mesh(flatGeometry(inner, null, 0.03), new THREE.MeshStandardMaterial({ color: 0x3f8a3a, roughness: 1 }));
      field.receiveShadow = true;
      scene.add(field);
      // dirt diamond + bases, centered on field centroid, rotated toward home plate (approx)
      const cx = inner.reduce((s, p) => s + p[0], 0) / inner.length;
      const cz = inner.reduce((s, p) => s + p[1], 0) / inner.length;
      const diamond = new THREE.Group();
      const dirt = new THREE.Mesh(new THREE.CircleGeometry(30, 40), new THREE.MeshStandardMaterial({ color: 0xb07a4c, roughness: 1 }));
      dirt.rotation.x = -Math.PI / 2;
      diamond.add(dirt);
      const grassIn = new THREE.Mesh(new THREE.CircleGeometry(19, 4), new THREE.MeshStandardMaterial({ color: 0x4a9a40, roughness: 1 }));
      grassIn.rotation.x = -Math.PI / 2;
      grassIn.rotation.z = Math.PI / 4;
      grassIn.position.y = 0.01;
      diamond.add(grassIn);
      const mound = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3, 0.3, 16), new THREE.MeshStandardMaterial({ color: 0xb07a4c }));
      mound.position.y = 0.15;
      diamond.add(mound);
      diamond.position.set(cx + 8, 0.04, cz + 18);
      scene.add(diamond);
      // warning track
    }
    // light towers
  }

  // Trees (instanced)
  const treePts = [];
  const inAnyBuilding = (x, z) => {
    for (const c of colliders) {
      const bb = c.bbox;
      if (x < bb.x0 || x > bb.x1 || z < bb.z0 || z > bb.z1) continue;
      if (pointInRing(x, z, c.outer)) return true;
    }
    return false;
  };
  for (const [x, z] of data.trees) if (!inAnyBuilding(x, z)) treePts.push([x, z, 0.85 + Math.random() * 0.5]);
  // scatter some trees in parks that have few mapped trees
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 3.2, 6);
  trunkGeo.translate(0, 1.6, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.6, 0);
  crownGeo.translate(0, 4.6, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 1 }), treePts.length);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), treePts.length);
  const m4 = new THREE.Matrix4();
  const greens = [0x4f7f36, 0x5d8f3c, 0x6b9a42, 0x457536, 0x7a9c3e];
  treePts.forEach(([x, z, s], i) => {
    m4.makeRotationY(Math.random() * 6.28);
    m4.scale(new THREE.Vector3(s, s * (0.9 + Math.random() * 0.3), s));
    m4.setPosition(x, 0, z);
    trunks.setMatrixAt(i, m4);
    crowns.setMatrixAt(i, m4);
    crowns.setColorAt(i, new THREE.Color(greens[i % greens.length]));
  });
  trunks.castShadow = true; crowns.castShadow = true;
  scene.add(trunks, crowns);

  // Gateway Arch
  const arch = buildArch();
  // orient along footprint axis
  let archAngle = 0;
  const fp = null;
  arch.position.set(-16.8, 0, 9.0);
  // footprint long axis: angle from +x is -72.49 deg; arch local x is its span axis
  archAngle = THREE.MathUtils.degToRad(-72.494);
  arch.rotation.y = -archAngle;
  scene.add(arch);
  // Arch legs as colliders
  const axis = new THREE.Vector2(Math.cos(archAngle), Math.sin(archAngle));
  for (const sgn of [-1, 1]) {
    const lx = arch.position.x + axis.x * sgn * 88, lz = arch.position.z + axis.y * sgn * 88;
    const r = 8.5;
    const ring = [];
    for (let i = 0; i < 10; i++) ring.push([lx + Math.cos((i / 10) * 6.283) * r, lz + Math.sin((i / 10) * 6.283) * r]);
    colliders.push({ rings: [ring], outer: ring, holes: [], bbox: bboxOf([ring]), h: 60, mh: 0 });
  }

  return { colliders, sun, hemi, sky, bMat, waterMat, inAnyBuilding, treeCount: treePts.length };
}

// ---------- collision ----------
export function solidAt(c, x, z) {
  if (!pointInRing(x, z, c.outer)) return false;
  for (const h of c.holes) if (pointInRing(x, z, h)) return false;
  return true;
}
export function resolveCircle(colliders, x, z, r, y = 0) {
  let hit = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const c of colliders) {
      const bb = c.bbox;
      if (x < bb.x0 - r || x > bb.x1 + r || z < bb.z0 - r || z > bb.z1 + r) continue;
      if (y > c.h) continue;
      const inside = solidAt(c, x, z);
      let best = null;
      for (const ring of c.rings) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          const res = distToSeg(x, z, a[0], a[1], b[0], b[1]);
          if (!best || res.d < best.d) best = res;
        }
      }
      if (!best) continue;
      if (inside) {
        let dx = x - best.cx, dz = z - best.cz;
        let d = Math.hypot(dx, dz);
        if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
        x = best.cx - (dx / d) * r; z = best.cz - (dz / d) * r;
        moved = true; hit = true;
      } else if (best.d < r) {
        let dx = x - best.cx, dz = z - best.cz;
        let d = best.d;
        if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
        x = best.cx + (dx / d) * r; z = best.cz + (dz / d) * r;
        moved = true; hit = true;
      }
    }
    if (!moved) break;
  }
  return { x, z, hit };
}

// Ray vs extruded polygons: returns distance or Infinity. Ray given by origin o and dir (unit), in 3D.
export function rayBuildings(colliders, o, d, maxDist) {
  let best = maxDist;
  for (const c of colliders) {
    const bb = c.bbox;
    // quick reject: segment bbox vs building bbox
    const ex = o.x + d.x * best, ez = o.z + d.z * best;
    if (Math.max(o.x, ex) < bb.x0 || Math.min(o.x, ex) > bb.x1 || Math.max(o.z, ez) < bb.z0 || Math.min(o.z, ez) > bb.z1) continue;
    // ground/roof check
    for (const ring of c.rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const t = segIntersect(o.x, o.z, d.x, d.z, a[0], a[1], b[0], b[1]);
        if (t !== null && t < best && t > 0) {
          const y = o.y + d.y * t;
          if (y >= c.mh && y <= c.h) best = t;
        }
      }
    }
    // ray starting inside
    if (solidAt(c, o.x, o.z) && o.y >= c.mh && o.y <= c.h) return 0;
  }
  return best;
}
function segIntersect(ox, oz, dx, dz, ax, az, bx, bz) {
  const sx = bx - ax, sz = bz - az;
  const den = dx * sz - dz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((ax - ox) * sz - (az - oz) * sx) / den;
  const u = ((ax - ox) * dz - (az - oz) * dx) / den;
  if (t >= 0 && u >= 0 && u <= 1) return t;
  return null;
}
export function lineOfSight(colliders, a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  if (len < 0.01) return true;
  d.divideScalar(len);
  return rayBuildings(colliders, a, d, len) >= len - 0.01;
}
