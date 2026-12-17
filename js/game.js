import * as THREE from 'three';
import { buildWorld, resolveCircle, rayBuildings, lineOfSight, pointInRing, solidAt, distToSeg, ROAD_KINDS_MAJOR } from './world.js';
import { Sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ---------------- renderer / scene ----------------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 5000);
scene.add(camera);
const sfx = new Sfx();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------- state ----------------
const G = {
  data: null, world: null, colliders: [],
  started: false, paused: true, dead: false,
  mode: 'foot', car: null,
  keys: new Set(), mouseDown: false, adsHeld: false,
  yaw: 0, pitch: 0, ads: 0,
  score: 0, kills: 0, wave: 1,
  time: 0, fps: 60, fpsAcc: 0, fpsN: 0,
  locked: false,
};

const player = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), vy: 0, onGround: true,
  health: 100, maxHealth: 100, lastHurt: -99, radius: 0.42, eye: 1.68, crouch: false,
  stepAcc: 0,
};

// ---------------- weapons ----------------
const WEAPONS = [
  { name: 'Assault Rifle', kind: 'rifle', dmg: 24, rpm: 620, mag: 30, reserve: 180, spread: 0.012, adsSpread: 0.003, auto: true, pellets: 1, reload: 1.9, recoil: 0.012, range: 300, color: 0x2b2e33 },
  { name: 'Tactical Pistol', kind: 'pistol', dmg: 34, rpm: 380, mag: 12, reserve: 96, spread: 0.008, adsSpread: 0.002, auto: false, pellets: 1, reload: 1.3, recoil: 0.02, range: 200, color: 0x3a3d42 },
  { name: 'Combat Shotgun', kind: 'shotgun', dmg: 13, rpm: 75, mag: 6, reserve: 36, spread: 0.07, adsSpread: 0.045, auto: false, pellets: 9, reload: 2.4, recoil: 0.05, range: 60, color: 0x4a3526 },
];
const ammo = WEAPONS.map((w) => ({ mag: w.mag, reserve: w.reserve }));
let curW = 0, lastShot = -99, reloading = 0, triggerLatch = false;
let recoilKick = 0, swayX = 0, swayY = 0, mouseDX = 0, mouseDY = 0, bobT = 0;

const viewmodel = new THREE.Group();
viewmodel.visible = false;
camera.add(viewmodel);
const gunModels = WEAPONS.map((w) => makeGun(w));
gunModels.forEach((m, i) => { m.visible = i === 0; viewmodel.add(m); });
const muzzleLight = new THREE.PointLight(0xffc070, 0, 12);
camera.add(muzzleLight);

function makeGun(w) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: w.color, metalness: 0.7, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.4, roughness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.7 });
  const box = (sx, sy, sz, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); g.add(m); return m; };
  const barrel = (r, len, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); g.add(m); return m; };
  let muzzleZ = -0.8;
  if (w.kind === 'rifle') {
    box(0.07, 0.09, 0.55, metal, 0, 0, -0.25);
    box(0.06, 0.07, 0.25, dark, 0, 0.005, -0.62);
    barrel(0.014, 0.3, metal, 0, 0.01, -0.85);
    box(0.05, 0.2, 0.08, dark, 0, -0.13, -0.2).rotation.x = 0.2;
    box(0.045, 0.11, 0.06, dark, 0, -0.1, 0.0).rotation.x = -0.3;
    box(0.06, 0.08, 0.22, dark, 0, -0.005, 0.12);
    box(0.02, 0.04, 0.06, metal, 0, 0.065, -0.45);
    box(0.03, 0.03, 0.12, dark, 0, 0.06, -0.1);
    muzzleZ = -1.0;
  } else if (w.kind === 'pistol') {
    box(0.045, 0.06, 0.24, metal, 0, 0.02, -0.1);
    box(0.04, 0.13, 0.06, dark, 0, -0.07, 0.0).rotation.x = -0.2;
    box(0.035, 0.025, 0.2, dark, 0, -0.02, -0.1);
    muzzleZ = -0.23;
  } else {
    box(0.06, 0.07, 0.4, metal, 0, 0, -0.2);
    barrel(0.018, 0.55, metal, 0, 0.025, -0.6);
    barrel(0.014, 0.5, dark, 0, -0.015, -0.58);
    box(0.05, 0.06, 0.16, wood, 0, -0.03, -0.42);
    box(0.045, 0.1, 0.06, wood, 0, -0.08, 0.0).rotation.x = -0.3;
    box(0.055, 0.09, 0.24, wood, 0, -0.02, 0.14);
    muzzleZ = -0.88;
  }
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const flash2 = flash.clone(); flash2.rotation.z = Math.PI / 2;
  const fg = new THREE.Group(); fg.add(flash, flash2); fg.position.set(0, 0.01, muzzleZ); fg.visible = false;
  g.add(fg);
  g.userData.flash = fg;
  g.userData.muzzle = new THREE.Vector3(0, 0.01, muzzleZ);
  g.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return g;
}

// ---------------- effects: tracers, particles ----------------
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 5, 1, true);
tracerGeo.rotateX(Math.PI / 2);
tracerGeo.translate(0, 0, -0.5);
function addTracer(from, to, color = 0xffe08a, width = 1) {
  const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(from);
  m.lookAt(to);
  const len = from.distanceTo(to);
  m.scale.set(width, width, Math.min(len, 14));
  m.userData = { len, speed: 260, dir: new THREE.Vector3().subVectors(to, from).normalize(), traveled: 0, life: 0.5 };
  scene.add(m);
  tracers.push(m);
}
const particles = [];
const partGeo = new THREE.SphereGeometry(0.08, 5, 4);
function burst(p, color, n = 8, speed = 3) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
    m.position.copy(p);
    m.userData = { v: new THREE.Vector3(rand(-1, 1), rand(0.2, 1.2), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1)), life: rand(0.3, 0.6) };
    scene.add(m); particles.push(m);
  }
}
function updateEffects(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    const u = t.userData;
    const step = u.speed * dt;
    t.position.addScaledVector(u.dir, step);
    u.traveled += step;
    u.life -= dt;
    t.material.opacity *= 0.9;
    if (u.traveled > u.len + 14 || u.life <= 0) { scene.remove(t); t.material.dispose(); tracers.splice(i, 1); }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.userData.life -= dt;
    p.userData.v.y -= 9 * dt;
    p.position.addScaledVector(p.userData.v, dt);
    p.material.opacity = Math.max(0, p.userData.life * 2);
    if (p.userData.life <= 0) { scene.remove(p); p.material.dispose(); particles.splice(i, 1); }
  }
}

// ---------------- cars ----------------
const CAR_TYPES = {
  sports: { name: 'Sports Car', color: 0xd62828, len: 4.3, wid: 1.9, h: 0.55, top: 140, accel: 13, mass: 1 },
  muscle: { name: 'Muscle Car', color: 0xf2a900, len: 4.9, wid: 2.0, h: 0.62, top: 125, accel: 11.5, mass: 1.2 },
  police: { name: 'Police Cruiser', color: 0xf2f2f2, len: 4.8, wid: 1.95, h: 0.65, top: 120, accel: 10.5, mass: 1.2, police: true },
  suv: { name: 'SUV', color: 0x2d3b4f, len: 5.0, wid: 2.05, h: 0.85, top: 105, accel: 8.5, mass: 1.5 },
  sedan: { name: 'Sedan', color: 0x6d7f91, len: 4.6, wid: 1.9, h: 0.62, top: 90, accel: 7, mass: 1.1 },
  taxi: { name: 'Taxi', color: 0xf4c430, len: 4.6, wid: 1.9, h: 0.62, top: 90, accel: 7, mass: 1.1 },
};
const cars = [];

function makeCarMesh(type) {
  const t = CAR_TYPES[type];
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: t.color, metalness: 0.55, roughness: 0.32 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1b2633, metalness: 0.8, roughness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
  const L = t.len, W = t.wid;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(W, t.h, L), body);
  lower.position.y = 0.42 + t.h / 2 - 0.1;
  g.add(lower);
  const cabinH = type === 'suv' ? 0.75 : 0.55;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, cabinH, L * (type === 'sports' ? 0.42 : 0.5)), type === 'police' ? body : glass);
  cabin.position.set(0, lower.position.y + t.h / 2 + cabinH / 2 - 0.02, type === 'sports' ? 0.15 : -0.05);
  g.add(cabin);
  if (type === 'police') {
    const win = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, cabinH * 0.55, L * 0.5 + 0.02), glass);
    win.position.copy(cabin.position); win.position.y += cabinH * 0.12;
    g.add(win);
    const doors = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, t.h * 0.7, L * 0.3), new THREE.MeshStandardMaterial({ color: 0x1d3f8f }));
    doors.position.set(0, lower.position.y, 0);
    g.add(doors);
    const bar = new THREE.Group();
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.25), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.25), new THREE.MeshBasicMaterial({ color: 0x2060ff }));
    r.position.x = -0.24; b.position.x = 0.24;
    bar.add(r, b); bar.position.set(0, cabin.position.y + cabinH / 2 + 0.07, cabin.position.z);
    g.add(bar);
    g.userData.lights = [r, b];
  }
  if (type === 'taxi') {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.25), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
    s.position.set(0, cabin.position.y + cabinH / 2 + 0.1, cabin.position.z);
    g.add(s);
  }
  // wheels
  const wheels = [];
  const wg = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 16);
  wg.rotateZ(Math.PI / 2);
  for (const [x, z] of [[-W / 2, -L * 0.32], [W / 2, -L * 0.32], [-W / 2, L * 0.32], [W / 2, L * 0.32]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x * 0.98, 0.36, z);
    const w = new THREE.Mesh(wg, dark);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0xbbbbbb, metalness: 0.8, roughness: 0.3 }));
    hub.rotation.z = Math.PI / 2;
    w.add(hub);
    pivot.add(w);
    g.add(pivot);
    wheels.push({ pivot, w, front: z < 0 });
  }
  // lights
  const hl = new THREE.MeshBasicMaterial({ color: 0xfff4d0 });
  const tl = new THREE.MeshBasicMaterial({ color: 0xc01818 });
  for (const x of [-W * 0.32, W * 0.32]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.05), hl); a.position.set(x, lower.position.y + 0.08, -L / 2 - 0.01); g.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.05), tl.clone()); b.position.set(x, lower.position.y + 0.08, L / 2 + 0.01); g.add(b);
    g.userData.tails = g.userData.tails || []; g.userData.tails.push(b);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  g.userData.wheels = wheels;
  return g;
}

function makeCar(type, x, z, heading, opts = {}) {
  const mesh = makeCarMesh(type);
  mesh.position.set(x, 0, z);
  mesh.rotation.y = heading;
  scene.add(mesh);
  const c = { type, t: CAR_TYPES[type], mesh, x, z, heading, speed: 0, steer: 0, ai: !!opts.ai, route: opts.route || null, ri: 0, dir: 1, radius: CAR_TYPES[type].len * 0.42, hitCd: 0 };
  cars.push(c);
  return c;
}

// ---------------- enemies ----------------
const enemies = [];
const pickups = [];

function makeBotMesh() {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: [0x4b5320, 0x3b3f2a, 0x5a4632, 0x2f3b45][Math.floor(Math.random() * 4)], roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd1a07a, roughness: 0.8 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.9 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.32), cloth); torso.position.y = 1.15; g.add(torso);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.45, 0.36), new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.8 })); vest.position.y = 1.2; g.add(vest);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), skin); head.position.y = 1.66; g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), cloth); helmet.position.y = 1.68; g.add(helmet);
  const legs = [];
  for (const x of [-0.14, 0.14]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.8, 0.22), pants);
    l.geometry.translate(0, -0.4, 0);
    l.position.set(x, 0.8, 0); g.add(l); legs.push(l);
  }
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.6), cloth); armR.position.set(0.24, 1.32, -0.25); g.add(armR);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.5), cloth); armL.position.set(-0.2, 1.3, -0.28); armL.rotation.y = 0.4; g.add(armL);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.7), new THREE.MeshStandardMaterial({ color: 0x111111 })); gun.position.set(0.2, 1.3, -0.5); g.add(gun);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legs, head, torso };
  return g;
}

function spawnEnemy(x, z) {
  const mesh = makeBotMesh();
  mesh.position.set(x, 0, z);
  scene.add(mesh);
  const e = { mesh, x, z, hp: 100, state: 'patrol', target: null, heading: rand(0, 6.28), speed: 0, fireCd: rand(0.5, 1.5), dead: false, deadT: 0, walkT: rand(0, 6), alert: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0 };
  enemies.push(e);
  return e;
}

function makePickup(x, z) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.45), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 }));
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.02), new THREE.MeshBasicMaterial({ color: 0xe02020 }));
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.02), new THREE.MeshBasicMaterial({ color: 0xe02020 }));
  c1.position.z = 0.23; c2.position.z = 0.23;
  g.add(box, c1, c2);
  g.position.set(x, 0.25, z);
  scene.add(g);
  pickups.push({ mesh: g, x, z, t: 0 });
}

// ---------------- road graph helpers ----------------
let roadPts = []; // sampled points on drivable roads {x,z,dx,dz,w,road,i}
function roadSamples(filter) {
  const out = [];
  for (const r of G.data.roads) {
    if (!filter(r)) continue;
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.floor(len / 12));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        out.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / len, dz: (b[1] - a[1]) / len, w: r.w, r });
      }
    }
  }
  return out;
}
const drivable = (r) => ROAD_KINDS_MAJOR.has(r.k) || r.k === 'service';
const mainRoad = (r) => ['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(r.k);

function clearSpot(x, z, rad = 1.2) {
  const res = resolveCircle(G.colliders, x, z, rad);
  return !res.hit;
}

// ---------------- setup ----------------
async function load() {
  const res = await fetch('data/stl-downtown.json');
  G.data = await res.json();
  G.world = buildWorld(scene, G.data);
  G.colliders = G.world.colliders;
  roadPts = roadSamples(drivable);
  setupEnvironment();
  placeCars();
  spawnWave(true);
  buildLandmarkMenu();
  const start = findStart();
  player.pos.set(start.x, 0, start.z);
  // face the Arch
  G.yaw = Math.atan2(-(0 - start.x), -(0 - start.z));
  drawMinimapStatic();
  $('loading').style.display = 'none';
  $('playBtn').disabled = false;
  window.__stlReady = true;
}

function setupEnvironment() {
  // simple gradient env map for the steel Arch reflections
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 32);
  grd.addColorStop(0, '#7fa6dc'); grd.addColorStop(0.5, '#f2cfa6'); grd.addColorStop(1, '#6d6258');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(tex).texture;
}

function findStart() {
  // Street spot west of the Old Courthouse, looking east toward the Arch
  const oc = G.data.landmarks['Old Courthouse'] || [-392, -110];
  let best = null;
  for (const p of roadPts) {
    if (!mainRoad(p.r)) continue;
    const d = Math.hypot(p.x - oc[0], p.z - oc[1]);
    if (d < 90 && clearSpot(p.x, p.z, 1.0) && (!best || d < best.d)) best = { x: p.x, z: p.z, d };
  }
  return best || { x: oc[0], z: oc[1] };
}

function placeCars() {
  const lm = G.data.landmarks;
  const spots = [
    ['sports', lm['Old Courthouse']], ['muscle', lm['Kiener Plaza']], ['police', lm['Busch Stadium']],
    ['suv', lm['Citygarden']], ['muscle', lm['Riverfront']], ['sports', lm['Busch Stadium']],
    ['police', [0, 0]], ['suv', lm['Old Courthouse']], ['sports', lm['Kiener Plaza']], ['muscle', lm['Citygarden']],
  ];
  for (const [type, target] of spots) {
    if (!target) continue;
    // find a road sample near target, park at road edge
    let best = null;
    for (const p of roadPts) {
      if (!mainRoad(p.r) && p.r.k !== 'service') continue;
      const d = Math.hypot(p.x - target[0], p.z - target[1]);
      if (d < 40) continue;
      if (!best || d < best.d) best = { ...p, d };
    }
    if (!best) continue;
    const off = best.w / 2 - 1.3;
    const x = best.x - best.dz * off, z = best.z + best.dx * off;
    if (!clearSpot(x, z, 2.2)) continue;
    if (cars.some((c) => Math.hypot(c.x - x, c.z - z) < 8)) continue;
    makeCar(type, x, z, Math.atan2(-best.dx, -best.dz));
  }
  // AI traffic on longer main roads
  const routes = G.data.roads.filter((r) => mainRoad(r) && polyLen(r.p) > 150);
  const types = ['sedan', 'taxi', 'suv', 'sedan', 'muscle', 'taxi', 'sedan', 'sports'];
  let n = 0;
  for (let i = 0; i < routes.length && n < 8; i += Math.max(1, Math.floor(routes.length / 10))) {
    const r = routes[i];
    const a = r.p[0], b = r.p[1];
    const heading = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
    if (cars.some((c) => Math.hypot(c.x - a[0], c.z - a[1]) < 10)) continue;
    const car = makeCar(types[n % types.length], a[0], a[1], heading, { ai: true, route: r });
    car.ri = 1;
    car.speed = 8;
    n++;
  }
}
function polyLen(p) { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; }

function spawnWave(initial = false) {
  const alive = enemies.filter((e) => !e.dead).length;
  const want = Math.min(26, 12 + G.wave * 2);
  const px = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
  const pz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
  let tries = 0;
  let count = alive;
  const samples = roadSamples(() => true);
  while (count < want && tries < 600) {
    tries++;
    const p = samples[Math.floor(Math.random() * samples.length)];
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d < 70 || d > 420) continue;
    if (!clearSpot(p.x, p.z, 0.8)) continue;
    if (enemies.some((e) => !e.dead && Math.hypot(e.x - p.x, e.z - p.z) < 12)) continue;
    spawnEnemy(p.x, p.z);
    count++;
  }
  if (!initial) toast(`Wave ${G.wave}: reinforcements incoming`);
}

// ---------------- input ----------------
const keyName = (e) => e.code;
document.addEventListener('keydown', (e) => {
  if (e.repeat) { G.keys.add(keyName(e)); return; }
  G.keys.add(keyName(e));
  if (!G.started) return;
  const c = e.code;
  if (c === 'Tab') { e.preventDefault(); togglePause(); return; }
  if (c === 'KeyM') { sfx.setMuted(!sfx.muted); toast(sfx.muted ? 'Sound off' : 'Sound on'); $('muteTag').textContent = sfx.muted ? '🔇 M' : '🔊 M'; }
  if (c === 'KeyT') toggleTeleport();
  if (G.paused || G.dead) return;
  if (c === 'KeyE' || c === 'KeyF') toggleCar();
  if (G.mode === 'foot') {
    if (c === 'KeyR') startReload();
    if (c === 'Digit1') switchWeapon(0);
    if (c === 'Digit2') switchWeapon(1);
    if (c === 'Digit3') switchWeapon(2);
    if (c === 'Space') { e.preventDefault(); if (player.onGround) { player.vy = 5.6; player.onGround = false; } }
  } else {
    if (c === 'KeyH') sfx.horn();
    if (c === 'Space') e.preventDefault();
  }
});
document.addEventListener('keyup', (e) => G.keys.delete(keyName(e)));

canvas.addEventListener('mousedown', (e) => {
  if (!G.started || G.paused || G.dead) return;
  if (!G.locked && !isTouch) { canvas.requestPointerLock(); return; }
  if (e.button === 0) { G.mouseDown = true; triggerLatch = false; }
  if (e.button === 2) G.adsHeld = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) G.mouseDown = false;
  if (e.button === 2) G.adsHeld = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('mousemove', (e) => {
  if (!G.locked || G.paused) return;
  const sens = 0.0022 * (1 - G.ads * 0.45);
  if (G.mode === 'foot') {
    G.yaw -= e.movementX * sens;
    G.pitch = clamp(G.pitch - e.movementY * sens, -1.45, 1.45);
  } else {
    G.carCamYaw = clamp((G.carCamYaw || 0) - e.movementX * sens, -2.6, 2.6);
    G.carCamPitch = clamp((G.carCamPitch || 0.25) + e.movementY * sens * 0.6, -0.1, 0.9);
  }
  mouseDX += e.movementX; mouseDY += e.movementY;
});
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
  if (!G.locked && G.started && !G.paused && !isTouch && !G.dead) setPaused(true);
});

$('playBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('respawnBtn').addEventListener('click', respawn);
$('tpBtn').addEventListener('click', toggleTeleport);

function startGame() {
  sfx.init();
  G.started = true;
  $('start').style.display = 'none';
  $('hud').style.display = 'block';
  viewmodel.visible = true;
  setPaused(false);
  toast('Welcome to Downtown St. Louis — find a car and press E');
}
function setPaused(p) {
  G.paused = p;
  $('pause').style.display = p && !G.dead ? 'flex' : 'none';
  if (p) {
    if (document.pointerLockElement) document.exitPointerLock();
    G.mouseDown = false;
    sfx.stopEngine();
  } else if (!isTouch) {
    canvas.requestPointerLock()?.catch?.(() => {});
  }
}
function togglePause() {
  if (tpOpen) { toggleTeleport(); return; }
  if (G.dead) return;
  setPaused(!G.paused);
}
document.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { /* browser exits pointer lock; pointerlockchange pauses */ }
});

// ---------------- teleport ----------------
let tpOpen = false;
function buildLandmarkMenu() {
  const list = $('tpList');
  const lm = G.data.landmarks;
  const order = ['Gateway Arch', 'Busch Stadium', 'Kiener Plaza', 'Citygarden', 'Old Courthouse', 'Riverfront'];
  list.innerHTML = '';
  order.forEach((name, i) => {
    if (!lm[name]) return;
    const b = document.createElement('button');
    b.className = 'tp';
    b.innerHTML = `<span>${i + 1}</span> ${name}`;
    b.addEventListener('click', () => teleport(name));
    list.appendChild(b);
  });
}
function toggleTeleport() {
  if (!G.started || G.dead) return;
  tpOpen = !tpOpen;
  $('teleport').style.display = tpOpen ? 'flex' : 'none';
  if (tpOpen) { if (document.pointerLockElement) document.exitPointerLock(); G.paused = true; sfx.stopEngine(); }
  else setPaused(false);
}
function teleport(name) {
  const lm = G.data.landmarks[name];
  if (!lm) return;
  if (G.mode === 'car') exitCar(true);
  // find nearest clear road point to landmark, a bit away so you see it
  let best = null;
  if (name === 'Gateway Arch') {
    // Viewpoint on the Old Courthouse side, looking east through the Arch toward the river
    best = { x: -392, z: -62 };
    if (!clearSpot(best.x, best.z, 1)) best = null;
  }
  for (const p of best ? [] : roadPts) {
    const d = Math.hypot(p.x - lm[0], p.z - lm[1]);
    const want = name === 'Gateway Arch' ? 150 : name === 'Busch Stadium' ? 150 : 60;
    const score = Math.abs(d - want);
    if (clearSpot(p.x, p.z, 1) && (!best || score < best.s)) best = { x: p.x, z: p.z, s: score };
  }
  if (!best) best = { x: lm[0], z: lm[1] };
  player.pos.set(best.x, 0, best.z);
  player.vy = 0;
  G.yaw = Math.atan2(-(lm[0] - best.x), -(lm[1] - best.z));
  G.pitch = name === 'Gateway Arch' ? 0.25 : 0;
  tpOpen = false;
  $('teleport').style.display = 'none';
  setPaused(false);
  toast(`Teleported to ${name}`);
}

// ---------------- cars: enter/exit ----------------
function nearestCar(maxD = 6.5) {
  let best = null, bd = maxD;
  for (const c of cars) {
    const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
function toggleCar() {
  if (G.mode === 'foot') {
    const c = nearestCar();
    if (!c) { toast('No car nearby'); return; }
    enterCar(c);
  } else exitCar(false);
}
function enterCar(c) {
  G.mode = 'car';
  G.car = c;
  c.ai = false;
  c.speed = 0;
  G.carCamYaw = 0; G.carCamPitch = 0.25;
  sfx.door(); sfx.startEngine();
  viewmodel.visible = false;
  toast(`Driving the ${c.t.name} — E to exit`);
}
function exitCar(silent) {
  const c = G.car;
  if (!c) return;
  // exit to the left side if clear, else right, else behind
  const fx = -Math.sin(c.heading), fz = -Math.cos(c.heading);
  const lx = -fz, lz = fx;
  const opts = [[lx * 2.6, lz * 2.6], [-lx * 2.6, -lz * 2.6], [-fx * 4, -fz * 4], [fx * 4, fz * 4]];
  let spot = null;
  for (const [ox, oz] of opts) {
    const x = c.x + ox, z = c.z + oz;
    if (clearSpot(x, z, player.radius)) { spot = { x, z }; break; }
  }
  if (!spot) spot = { x: c.x, z: c.z };
  player.pos.set(spot.x, 0, spot.z);
  player.vy = 0;
  G.yaw = c.heading;
  c.speed = 0;
  G.mode = 'foot';
  G.car = null;
  sfx.door(); sfx.stopEngine();
  viewmodel.visible = true;
  if (!silent) toast('On foot');
}

// ---------------- weapons logic ----------------
function switchWeapon(i) {
  if (i === curW) return;
  gunModels[curW].visible = false;
  curW = i;
  gunModels[curW].visible = true;
  reloading = 0;
  swapAnim = 0.25;
}
let swapAnim = 0;
function startReload() {
  const w = WEAPONS[curW], a = ammo[curW];
  if (reloading > 0 || a.mag >= w.mag || a.reserve <= 0) return;
  reloading = w.reload;
  sfx.reload();
}
function finishReload() {
  const w = WEAPONS[curW], a = ammo[curW];
  const need = w.mag - a.mag;
  const take = Math.min(need, a.reserve);
  a.mag += take; a.reserve -= take;
}

const raycaster = new THREE.Raycaster();
function shoot() {
  const w = WEAPONS[curW], a = ammo[curW];
  const now = G.time;
  if (reloading > 0 || swapAnim > 0) return;
  if (now - lastShot < 60 / w.rpm) return;
  if (!w.auto && triggerLatch) return;
  triggerLatch = true;
  if (a.mag <= 0) {
    lastShot = now;
    sfx.tone(1800, 0.04, 0.15, 'square');
    if (a.reserve > 0) startReload();
    return;
  }
  lastShot = now;
  a.mag--;
  sfx.shot(w.kind);
  const gm = gunModels[curW];
  gm.userData.flash.visible = true;
  gm.userData.flash.rotation.z = Math.random() * 6.28;
  flashT = 0.045;
  muzzleLight.position.copy(camera.localToWorld(gm.position.clone().add(gm.userData.muzzle)));
  muzzleLight.intensity = 6;
  recoilKick += w.recoil;
  G.pitch += w.recoil * 0.6;

  const origin = camera.getWorldPosition(new THREE.Vector3());
  const dir0 = camera.getWorldDirection(new THREE.Vector3());
  const spread = (G.ads > 0.5 ? w.adsSpread : w.spread) * (G.keys.has('ShiftLeft') ? 1.6 : 1);
  const muzzleWorld = gm.localToWorld(gm.userData.muzzle.clone());
  let hitAny = false, headAny = false;
  for (let p = 0; p < w.pellets; p++) {
    const dir = dir0.clone();
    dir.x += rand(-spread, spread); dir.y += rand(-spread, spread); dir.z += rand(-spread, spread);
    dir.normalize();
    const wallD = rayBuildings(G.colliders, origin, dir, w.range);
    let bestD = Math.min(wallD, w.range), hitE = null, head = false;
    for (const e of enemies) {
      if (e.dead) continue;
      const c = new THREE.Vector3(e.x, 1.05, e.z);
      const hc = new THREE.Vector3(e.x, 1.66, e.z);
      const dh = raySphere(origin, dir, hc, 0.22);
      const db = rayCapsule(origin, dir, e.x, e.z, 0.42, 0.3, 1.55);
      if (dh !== null && dh < bestD) { bestD = dh; hitE = e; head = true; }
      else if (db !== null && db < bestD) { bestD = db; hitE = e; head = false; }
    }
    let hitCar = null;
    for (const c of cars) {
      if (c === G.car) continue;
      const d = raySphere(origin, dir, new THREE.Vector3(c.x, 0.8, c.z), c.radius);
      if (d !== null && d < bestD) { bestD = d; hitCar = c; hitE = null; }
    }
    const end = origin.clone().addScaledVector(dir, bestD);
    if (p === 0 || w.pellets < 4) addTracer(muzzleWorld, end, 0xffe6a0, 1);
    else if (p % 3 === 0) addTracer(muzzleWorld, end, 0xffe6a0, 0.7);
    if (hitE) {
      hitAny = true; headAny = headAny || head;
      damageEnemy(hitE, w.dmg * (head ? 2.2 : 1), dir);
      burst(end, 0xb01818, 5, 2.5);
    } else if (hitCar) {
      burst(end, 0xffcc66, 5, 3);
    } else if (wallD <= w.range && bestD === wallD) {
      burst(end, 0xcfc6b8, 4, 2);
    }
  }
  if (hitAny) {
    showHitmarker(headAny);
    sfx.hit(headAny);
  }
}
let flashT = 0;
function raySphere(o, d, c, r) {
  const oc = new THREE.Vector3().subVectors(o, c);
  const b = oc.dot(d);
  const cc = oc.dot(oc) - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : null;
}
function rayCapsule(o, d, cx, cz, r, y0, y1) {
  // vertical cylinder approx
  const ox = o.x - cx, oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-8) return null;
  const b = 2 * (ox * d.x + oz * d.z);
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t <= 0) return null;
  const y = o.y + d.y * t;
  return y >= y0 && y <= y1 ? t : null;
}
function damageEnemy(e, dmg, dir) {
  e.hp -= dmg;
  e.alert = 6;
  if (e.hp <= 0 && !e.dead) killEnemy(e, dir, 100);
}
function killEnemy(e, dir, pts) {
  e.dead = true;
  e.deadT = 0;
  G.kills++;
  G.score += pts;
  if (dir) { e.fallDir = Math.atan2(dir.x, dir.z); }
  if (Math.random() < 0.28) makePickup(e.x, e.z);
  addFeed(pts === 100 ? '+100' : `+${pts} roadkill`);
}

// ---------------- damage player ----------------
function hurtPlayer(dmg) {
  if (G.dead) return;
  player.health -= dmg;
  player.lastHurt = G.time;
  sfx.hurt();
  $('damageVignette').style.opacity = '1';
  setTimeout(() => ($('damageVignette').style.opacity = '0'), 180);
  if (player.health <= 0) {
    player.health = 0;
    G.dead = true;
    G.paused = true;
    if (document.pointerLockElement) document.exitPointerLock();
    $('dead').style.display = 'flex';
    $('deadStats').textContent = `Score ${G.score} · ${G.kills} enemies down`;
    sfx.stopEngine();
  }
}
function respawn() {
  G.dead = false;
  $('dead').style.display = 'none';
  if (G.mode === 'car') exitCar(true);
  const s = findStart();
  player.pos.set(s.x, 0, s.z);
  player.health = 100;
  G.yaw = Math.atan2(-(0 - s.x), -(0 - s.z));
  G.pitch = 0;
  ammo.forEach((a, i) => { a.mag = WEAPONS[i].mag; a.reserve = WEAPONS[i].reserve; });
  setPaused(false);
}

// ---------------- update: player on foot ----------------
function updateFoot(dt) {
  const k = G.keys;
  let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
  let s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
  f += touchMove.y; s += touchMove.x;
  const sprint = (k.has('ShiftLeft') || k.has('ShiftRight')) && f > 0 && G.ads < 0.5;
  const speed = (sprint ? 8.2 : 4.6) * (G.ads > 0.5 ? 0.6 : 1);
  const sin = Math.sin(G.yaw), cos = Math.cos(G.yaw);
  let mx = -sin * f + cos * s;
  let mz = -cos * f - sin * s;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const accel = player.onGround ? 14 : 4;
  player.vel.x += (mx * speed - player.vel.x) * Math.min(1, accel * dt);
  player.vel.z += (mz * speed - player.vel.z) * Math.min(1, accel * dt);
  let nx = player.pos.x + player.vel.x * dt;
  let nz = player.pos.z + player.vel.z * dt;
  const res = resolveCircle(G.colliders, nx, nz, player.radius, player.pos.y + 0.3);
  player.pos.x = res.x; player.pos.z = res.z;
  // jump / gravity
  player.vy -= 16 * dt;
  player.pos.y += player.vy * dt;
  if (player.pos.y <= 0) { player.pos.y = 0; player.vy = 0; player.onGround = true; }
  // footsteps
  const sp = Math.hypot(player.vel.x, player.vel.z);
  if (player.onGround && sp > 1) {
    player.stepAcc += sp * dt;
    if (player.stepAcc > 2.3) { player.stepAcc = 0; sfx.step(sprint); }
  }
  bobT += sp * dt * 1.6;

  // camera
  camera.position.set(player.pos.x, player.pos.y + player.eye + (player.onGround ? Math.sin(bobT * 2) * 0.025 * Math.min(1, sp / 4) : 0), player.pos.z);
  camera.rotation.set(0, 0, 0);
  camera.rotateY(G.yaw);
  camera.rotateX(G.pitch);
  const targetFov = 75 - 25 * G.ads;
  camera.fov += (targetFov - camera.fov) * Math.min(1, 12 * dt);
  camera.updateProjectionMatrix();

  // ADS
  const adsTarget = G.adsHeld || touchAds ? 1 : 0;
  G.ads += (adsTarget - G.ads) * Math.min(1, 14 * dt);

  // viewmodel
  swapAnim = Math.max(0, swapAnim - dt);
  recoilKick *= Math.pow(0.0005, dt);
  swayX += (-mouseDX * 0.0006 - swayX) * Math.min(1, 10 * dt);
  swayY += (mouseDY * 0.0006 - swayY) * Math.min(1, 10 * dt);
  mouseDX = 0; mouseDY = 0;
  const hip = new THREE.Vector3(0.26, -0.24, -0.5);
  const adsP = new THREE.Vector3(0, WEAPONS[curW].kind === 'pistol' ? -0.1 : -0.115, -0.42);
  const p = hip.clone().lerp(adsP, G.ads);
  p.y += Math.sin(bobT * 2) * 0.008 * Math.min(1, sp / 4) * (1 - G.ads) - swapAnim * 0.6 - reloading * 0.0;
  p.x += Math.cos(bobT) * 0.006 * Math.min(1, sp / 4) * (1 - G.ads) + swayX * (1 - G.ads * 0.7);
  p.z += recoilKick * 1.2;
  if (reloading > 0) { p.y -= 0.08; }
  viewmodel.scale.setScalar(0.78);
  viewmodel.position.lerp(p, Math.min(1, 18 * dt));
  viewmodel.rotation.x = recoilKick * 2.5 + swayY * 0.8 - (reloading > 0 ? 0.35 : 0) - swapAnim * 1.2;
  viewmodel.rotation.y = swayX * 0.8;
  viewmodel.rotation.z = reloading > 0 ? 0.3 : 0;

  // shooting
  if ((G.mouseDown || touchFire) && (G.locked || isTouch)) shoot();
  if (reloading > 0) {
    reloading -= dt;
    if (reloading <= 0) { reloading = 0; finishReload(); }
  }
  flashT -= dt;
  if (flashT <= 0) gunModels[curW].userData.flash.visible = false;
  muzzleLight.intensity *= Math.pow(0.0001, dt);

  // prompt
  const nc = nearestCar();
  setPrompt(nc ? `Press <b>E</b> to drive the ${nc.t.name}` : '');
}

// ---------------- update: driving ----------------
function updateCar(dt) {
  const c = G.car, k = G.keys;
  const th = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + touchMove.y;
  const st = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + touchMove.x;
  const hand = k.has('Space');
  const top = c.t.top / 2.237; // mph -> m/s
  if (th > 0) {
    if (c.speed < 0) c.speed += 22 * dt;
    else c.speed += c.t.accel * (1 - Math.max(0, c.speed) / top) * dt * th;
  } else if (th < 0) {
    if (c.speed > 1) c.speed -= 24 * dt;
    else c.speed -= 7 * dt * (1 - Math.max(0, -c.speed) / 10);
  } else {
    c.speed *= Math.pow(0.55, dt);
  }
  if (hand) c.speed *= Math.pow(0.25, dt);
  c.speed = clamp(c.speed, -11, top);
  const steerTarget = -st * 0.55 * (1 - Math.min(0.55, Math.abs(c.speed) / 60));
  c.steer += (steerTarget - c.steer) * Math.min(1, 8 * dt);
  const grip = hand ? 2.2 : 9;
  const turnRate = (c.speed / 2.7) * Math.tan(c.steer) * Math.min(1, Math.abs(c.speed) / 3 + 0.2);
  c.heading += turnRate * dt * (hand ? 1.35 : 1);
  // lateral slip for drift feel
  const fx = -Math.sin(c.heading), fz = -Math.cos(c.heading);
  c.slip = (c.slip || 0) * Math.pow(hand ? 0.6 : 0.02, dt) + turnRate * c.speed * 0.04 * dt * 10;
  c.slip = clamp(c.slip, -6, 6);
  const rx = fz, rz = -fx;
  let nx = c.x + fx * c.speed * dt + rx * c.slip * dt * (hand ? 1 : 0.35);
  let nz = c.z + fz * c.speed * dt + rz * c.slip * dt * (hand ? 1 : 0.35);
  const res = resolveCircle(G.colliders, nx, nz, c.radius, 0.5);
  if (res.hit) {
    if (Math.abs(c.speed) > 8 && c.hitCd <= 0) { sfx.crash(Math.abs(c.speed)); c.hitCd = 0.4; shake = 0.25; }
    c.speed *= 0.35;
  }
  c.hitCd -= dt;
  // car vs car
  for (const o of cars) {
    if (o === c) continue;
    const dx = res.x - o.x, dz = res.z - o.z;
    const d = Math.hypot(dx, dz), min = c.radius + o.radius;
    if (d < min && d > 0.001) {
      res.x = o.x + (dx / d) * min; res.z = o.z + (dz / d) * min;
      o.x -= (dx / d) * 0.3; o.z -= (dz / d) * 0.3;
      if (Math.abs(c.speed) > 6 && c.hitCd <= 0) { sfx.crash(Math.abs(c.speed)); c.hitCd = 0.4; }
      c.speed *= 0.6;
    }
  }
  c.x = res.x; c.z = res.z;
  // river: can't drive into water (simple: west bank ~ x>140 near arch; use polygon)
  if (inRiver(c.x, c.z)) { c.x -= fx * c.speed * dt * 1.5; c.z -= fz * c.speed * dt * 1.5; c.speed *= -0.3; }
  c.mesh.position.set(c.x, 0, c.z);
  c.mesh.rotation.y = c.heading;
  c.mesh.rotation.z = -c.steer * c.speed * 0.012;
  const wheels = c.mesh.userData.wheels;
  for (const w of wheels) { w.w.rotation.x -= (c.speed * dt) / 0.36; if (w.front) w.pivot.rotation.y = c.steer; }
  for (const t of c.mesh.userData.tails || []) t.material.color.setHex(th < 0 || hand ? 0xff3030 : 0x801010);
  if (c.mesh.userData.lights) {
    const on = Math.floor(G.time * 5) % 2 === 0;
    c.mesh.userData.lights[0].visible = on; c.mesh.userData.lights[1].visible = !on;
  }
  // run over enemies
  if (Math.abs(c.speed) > 5) {
    for (const e of enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - c.x, e.z - c.z) < c.radius + 0.6) {
        killEnemy(e, { x: fx * Math.sign(c.speed), z: fz * Math.sign(c.speed) }, 50);
        burst(new THREE.Vector3(e.x, 1, e.z), 0xb01818, 8, 4);
      }
    }
  }
  sfx.updateEngine(true, c.speed * 2.237 * 0.45, th !== 0);

  // chase camera
  G.carCamYaw = (G.carCamYaw || 0) * Math.pow(0.2, dt);
  const yaw = c.heading + (G.carCamYaw || 0);
  const pitch = G.carCamPitch ?? 0.25;
  const dist = 7.5 + Math.abs(c.speed) * 0.06;
  const camTarget = new THREE.Vector3(c.x, 1.6, c.z);
  const desired = new THREE.Vector3(c.x + Math.sin(yaw) * dist * Math.cos(pitch), 1.6 + dist * Math.sin(pitch) + 1.2, c.z + Math.cos(yaw) * dist * Math.cos(pitch));
  // keep camera out of buildings: pull in if blocked
  const cd = new THREE.Vector3().subVectors(desired, camTarget);
  const cl = cd.length(); cd.divideScalar(cl);
  const hitD = rayBuildings(G.colliders, camTarget, cd, cl);
  if (hitD < cl) desired.copy(camTarget).addScaledVector(cd, Math.max(1.5, hitD - 0.4));
  camera.position.lerp(desired, Math.min(1, 7 * dt));
  if (shake > 0) { camera.position.x += rand(-shake, shake); camera.position.y += rand(-shake, shake); shake -= dt; }
  camera.up.set(0, 1, 0);
  camera.lookAt(c.x + fx * 4, 1.4, c.z + fz * 4);
  camera.fov += (72 + Math.min(14, Math.abs(c.speed) * 0.35) - camera.fov) * Math.min(1, 4 * dt);
  camera.updateProjectionMatrix();
  setPrompt('Press <b>E</b> to exit · <b>H</b> horn · <b>Space</b> handbrake');
}
let shake = 0;

let riverPolys = null;
function inRiver(x, z) {
  if (!riverPolys) riverPolys = G.data.water.filter((w) => w.river);
  for (const w of riverPolys) {
    if (pointInRing(x, z, w.p)) {
      let hole = false;
      for (const h of w.holes || []) if (pointInRing(x, z, h)) hole = true;
      if (!hole) return true;
    }
  }
  return false;
}

// ---------------- AI traffic ----------------
function updateTraffic(dt) {
  for (const c of cars) {
    if (!c.ai || c === G.car) continue;
    const r = c.route;
    const pts = r.p;
    let tgt = pts[c.ri];
    if (!tgt) { c.dir = -1; c.ri = pts.length - 2; tgt = pts[c.ri]; }
    const dx = tgt[0] - c.x, dz = tgt[1] - c.z;
    const d = Math.hypot(dx, dz);
    if (d < 4) {
      c.ri += c.dir;
      if (c.ri >= pts.length) { c.dir = -1; c.ri = pts.length - 2; }
      if (c.ri < 0) { c.dir = 1; c.ri = 1; }
      continue;
    }
    // drive on right side of road
    const ux = dx / d, uz = dz / d;
    const lane = Math.min(2.5, r.w / 4);
    const tx = tgt[0] - uz * lane * c.dir * -1, tz = tgt[1] + ux * lane * c.dir * -1;
    const want = Math.atan2(-(tx - c.x), -(tz - c.z));
    let diff = want - c.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    c.heading += clamp(diff, -2 * dt, 2 * dt);
    // slow for obstacles ahead
    let targetSpeed = 9;
    const fx = -Math.sin(c.heading), fz = -Math.cos(c.heading);
    for (const o of cars) {
      if (o === c) continue;
      const ox = o.x - c.x, oz = o.z - c.z;
      const ahead = ox * fx + oz * fz;
      if (ahead > 0 && ahead < 12 && Math.abs(ox * fz - oz * fx) < 3) targetSpeed = 0;
    }
    if (G.mode === 'foot') {
      const ox = player.pos.x - c.x, oz = player.pos.z - c.z;
      const ahead = ox * fx + oz * fz;
      if (ahead > 0 && ahead < 12 && Math.abs(ox * fz - oz * fx) < 3) targetSpeed = 0;
    }
    c.speed += (targetSpeed - c.speed) * Math.min(1, 2 * dt);
    let nx = c.x + fx * c.speed * dt, nz = c.z + fz * c.speed * dt;
    const res = resolveCircle(G.colliders, nx, nz, c.radius, 0.5);
    if (res.hit) { c.speed = 0; c.ri += c.dir; }
    c.x = res.x; c.z = res.z;
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = c.heading;
    for (const w of c.mesh.userData.wheels) w.w.rotation.x -= (c.speed * dt) / 0.36;
  }
}

// ---------------- enemies AI ----------------
let enemyShotsEnabled = true;
function updateEnemies(dt) {
  const px = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
  const pz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
  const py = G.mode === 'car' ? 1.2 : player.pos.y + 1.4;
  let alive = 0;
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.dead) {
      e.deadT += dt;
      const t = Math.min(1, e.deadT / 0.5);
      e.mesh.rotation.x = (-Math.PI / 2) * t;
      if (e.fallDir !== undefined) e.mesh.rotation.y = e.fallDir;
      e.mesh.position.y = 0.2 * t;
      if (e.deadT > 6) {
        e.mesh.traverse((o) => { if (o.material) o.material.transparent = true, (o.material.opacity = Math.max(0, 1 - (e.deadT - 6) / 1.5)); });
      }
      if (e.deadT > 7.5) { scene.remove(e.mesh); enemies.splice(i, 1); }
      continue;
    }
    alive++;
    const dx = px - e.x, dz = pz - e.z;
    const dist = Math.hypot(dx, dz);
    const eye = new THREE.Vector3(e.x, 1.6, e.z);
    const pp = new THREE.Vector3(px, py, pz);
    const sees = dist < 55 && !G.dead && lineOfSight(G.colliders, eye, pp);
    if (sees) e.alert = 5;
    else e.alert -= dt;
    let mvx = 0, mvz = 0, spd = 0;
    if (e.alert > 0 && !G.dead) {
      e.state = 'combat';
      const ang = Math.atan2(dx, dz);
      e.heading = ang;
      e.strafeT -= dt;
      if (e.strafeT <= 0) { e.strafe *= -1; e.strafeT = rand(0.8, 2); }
      if (dist > 28) { mvx = dx / dist; mvz = dz / dist; spd = 3.6; }
      else if (dist < 9) { mvx = -dx / dist; mvz = -dz / dist; spd = 2.5; }
      else { mvx = (dz / dist) * e.strafe; mvz = (-dx / dist) * e.strafe; spd = 2.2; }
      // shooting
      e.fireCd -= dt;
      if (sees && e.fireCd <= 0 && dist < 50 && enemyShotsEnabled) {
        e.fireCd = rand(0.9, 1.8);
        enemyShoot(e, pp, dist);
      }
    } else {
      e.state = 'patrol';
      if (!e.target || Math.hypot(e.target.x - e.x, e.target.z - e.z) < 2) {
        const near = roadPts.filter((p) => Math.hypot(p.x - e.x, p.z - e.z) < 60);
        e.target = near.length ? near[Math.floor(Math.random() * near.length)] : { x: e.x + rand(-20, 20), z: e.z + rand(-20, 20) };
      }
      const tx = e.target.x - e.x, tz = e.target.z - e.z;
      const tl = Math.hypot(tx, tz) || 1;
      mvx = tx / tl; mvz = tz / tl; spd = 1.5;
      e.heading = Math.atan2(mvx, mvz);
    }
    // separation
    for (const o of enemies) {
      if (o === e || o.dead) continue;
      const sx = e.x - o.x, sz = e.z - o.z;
      const sd = Math.hypot(sx, sz);
      if (sd < 1.4 && sd > 0.001) { mvx += (sx / sd) * 0.8; mvz += (sz / sd) * 0.8; }
    }
    let nx = e.x + mvx * spd * dt, nz = e.z + mvz * spd * dt;
    if (G.mode === 'foot' && Math.hypot(nx - px, nz - pz) < 1.1) { nx = e.x; nz = e.z; }
    const res = resolveCircle(G.colliders, nx, nz, 0.4, 0.5);
    if (res.hit && e.state === 'patrol') e.target = null;
    e.x = res.x; e.z = res.z;
    e.mesh.position.x = e.x; e.mesh.position.z = e.z;
    let dh = e.heading - e.mesh.rotation.y;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    e.mesh.rotation.y += dh * Math.min(1, 8 * dt);
    e.mesh.rotation.x = 0;
    e.walkT += dt * (spd > 2 ? 11 : 7) * (spd > 0.1 ? 1 : 0);
    const legs = e.mesh.userData.legs;
    legs[0].rotation.x = Math.sin(e.walkT) * 0.6;
    legs[1].rotation.x = -Math.sin(e.walkT) * 0.6;
  }
  G.aliveEnemies = alive;
  if (alive < 5 && G.time - (G.lastWave || 0) > 8) {
    G.lastWave = G.time;
    G.wave++;
    spawnWave();
  }
  // pickups
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    p.mesh.rotation.y += dt * 1.5;
    p.mesh.position.y = 0.3 + Math.sin(p.t * 3) * 0.08;
    const qx = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
    const qz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
    if (Math.hypot(p.x - qx, p.z - qz) < 1.8 && player.health < player.maxHealth) {
      player.health = Math.min(player.maxHealth, player.health + 35);
      sfx.pickup();
      addFeed('+35 health');
      scene.remove(p.mesh);
      pickups.splice(i, 1);
    }
  }
}

function enemyShoot(e, pp, dist) {
  const from = new THREE.Vector3(e.x + Math.sin(e.heading) * 0.6, 1.35, e.z + Math.cos(e.heading) * 0.6);
  const moving = G.mode === 'car' ? Math.abs(G.car.speed) > 6 : Math.hypot(player.vel.x, player.vel.z) > 3;
  const hitChance = clamp(0.62 - dist / 110 - (moving ? 0.25 : 0), 0.08, 0.6);
  const hit = Math.random() < hitChance;
  const to = pp.clone();
  if (!hit) { to.x += rand(-2.5, 2.5); to.y += rand(-1.2, 1.8); to.z += rand(-2.5, 2.5); }
  const dir = new THREE.Vector3().subVectors(to, from).normalize();
  const wallD = rayBuildings(G.colliders, from, dir, 80);
  const end = from.clone().addScaledVector(dir, Math.min(wallD, hit ? from.distanceTo(pp) : 60));
  addTracer(from, end, 0xff6a4a, 0.9);
  sfx.enemyShot(dist);
  if (hit) {
    const dmg = G.mode === 'car' ? rand(2, 4) : rand(5, 10);
    hurtPlayer(dmg);
  }
}

// ---------------- HUD ----------------
let toastT = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.opacity = '1';
  toastT = 3;
}
function addFeed(msg) {
  const f = document.createElement('div');
  f.textContent = msg;
  $('feed').appendChild(f);
  setTimeout(() => f.remove(), 2200);
}
function setPrompt(html) {
  const p = $('prompt');
  if (p.innerHTML !== html) p.innerHTML = html;
  p.style.display = html ? 'block' : 'none';
}
let hitT = 0;
function showHitmarker(head) {
  const h = $('hitmarker');
  h.style.opacity = '1';
  h.classList.toggle('head', head);
  hitT = 0.12;
}

function updateHud(dt) {
  $('healthFill').style.width = `${player.health}%`;
  $('healthFill').style.background = player.health > 50 ? 'linear-gradient(90deg,#3fbf6a,#8fe39a)' : player.health > 25 ? 'linear-gradient(90deg,#e0a020,#f0c860)' : 'linear-gradient(90deg,#d03030,#f06060)';
  $('healthNum').textContent = Math.ceil(player.health);
  $('score').textContent = G.score;
  $('wave').textContent = G.wave;
  const w = WEAPONS[curW], a = ammo[curW];
  $('wname').textContent = w.name;
  $('ammo').innerHTML = `${a.mag}<small> / ${a.reserve}</small>`;
  $('weaponPanel').style.display = G.mode === 'foot' ? 'block' : 'none';
  $('speedo').style.display = G.mode === 'car' ? 'block' : 'none';
  $('crosshair').style.display = G.mode === 'foot' && G.ads < 0.7 ? 'block' : G.mode === 'foot' ? 'block' : 'none';
  $('crosshair').style.opacity = G.ads > 0.7 ? '0.25' : '1';
  if (G.mode === 'car' && G.car) {
    $('mph').textContent = Math.round(Math.abs(G.car.speed) * 2.237);
    $('carName').textContent = G.car.t.name + (G.car.speed < -0.5 ? ' · R' : '');
  }
  $('modeTag').textContent = G.mode === 'car' ? 'DRIVING' : 'ON FOOT';
  G.fpsAcc += dt; G.fpsN++;
  if (G.fpsAcc > 0.5) { G.fps = G.fpsN / G.fpsAcc; G.fpsAcc = 0; G.fpsN = 0; $('fps').textContent = `${Math.round(G.fps)} FPS`; }
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = '0'; }
  if (hitT > 0) { hitT -= dt; if (hitT <= 0) $('hitmarker').style.opacity = '0'; }
  // compass
  const yaw = G.mode === 'car' && G.car ? G.car.heading : G.yaw;
  const deg = ((-yaw * 180) / Math.PI + 360) % 360; // yaw 0 faces -z = north? forward = (-sin yaw, -cos yaw); yaw 0 -> -z -> north
  $('compass').textContent = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
  drawMinimap();
}

// regen
function regen(dt) {
  if (!G.dead && player.health < player.maxHealth && G.time - player.lastHurt > 5) {
    player.health = Math.min(player.maxHealth, player.health + 7 * dt);
  }
}

// ---------------- minimap ----------------
const mm = $('minimap');
const mmCtx = mm.getContext('2d');
let mmStatic = null;
const MM_SCALE = 0.55; // pixels per meter in static map
function drawMinimapStatic() {
  const d = G.data;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const arr of [d.roads, d.buildings, d.parks]) for (const e of arr) for (const p of e.p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  x1 = Math.max(x1, 950);
  const W = Math.ceil((x1 - x0) * MM_SCALE) + 4, H = Math.ceil((z1 - z0) * MM_SCALE) + 4;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = (x) => (x - x0) * MM_SCALE + 2, Z = (z) => (z - z0) * MM_SCALE + 2;
  g.fillStyle = '#d8d1c4'; g.fillRect(0, 0, W, H);
  const poly = (ring, fill) => { g.beginPath(); ring.forEach((p, i) => (i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1])))); g.closePath(); g.fillStyle = fill; g.fill(); };
  for (const p of d.parks) poly(p.p, '#9cc27a');
  if (d.arch_grounds) poly(d.arch_grounds, '#93bd70');
  for (const w of d.water) { poly(w.p, '#5b93ad'); for (const h of w.holes || []) poly(h, '#d8d1c4'); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of d.roads) {
    g.beginPath(); r.p.forEach((p, i) => (i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))));
    g.strokeStyle = r.k === 'motorway' || r.k === 'motorway_link' ? '#8d8a86' : '#f7f4ee';
    g.lineWidth = Math.max(1.2, r.w * MM_SCALE * 0.8);
    g.stroke();
  }
  for (const b of d.buildings) poly(b.p, b.stadium ? '#9c4634' : '#a39a8c');
  mmStatic = { c, x0, z0 };
}
function drawMinimap() {
  if (!mmStatic) return;
  const size = mm.width;
  const g = mmCtx;
  const px = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
  const pz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
  const heading = G.mode === 'car' && G.car ? G.car.heading : G.yaw;
  const zoom = 1.0;
  const cx = (px - mmStatic.x0) * MM_SCALE * zoom + 2, cz = (pz - mmStatic.z0) * MM_SCALE * zoom + 2;
  g.save();
  g.clearRect(0, 0, size, size);
  g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#d8d1c4'; g.fillRect(0, 0, size, size);
  g.drawImage(mmStatic.c, size / 2 - cx, size / 2 - cz);
  const toMM = (x, z) => [size / 2 + (x - px) * MM_SCALE, size / 2 + (z - pz) * MM_SCALE];
  // cars
  for (const c of cars) {
    const [x, y] = toMM(c.x, c.z);
    g.fillStyle = c === G.car ? '#ffffff' : '#2f6fd6';
    g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
  }
  // enemies
  for (const e of enemies) {
    if (e.dead) continue;
    const [x, y] = toMM(e.x, e.z);
    g.fillStyle = '#e0302a';
    g.beginPath(); g.arc(x, y, 2.8, 0, 7); g.fill();
  }
  // landmarks
  const lm = G.data.landmarks;
  for (const [name, col] of [['Gateway Arch', '#c0c6cc'], ['Busch Stadium', '#b0302a'], ['Kiener Plaza', '#3a8a3a'], ['Citygarden', '#3a8a3a']]);
  const marks = [['Gateway Arch', '#f2f4f6', 'A'], ['Busch Stadium', '#c8322a', 'B'], ['Kiener Plaza', '#2f7d32', 'K'], ['Citygarden', '#2f7d32', 'C']];
  g.font = 'bold 9px Raleway, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [name, col, label] of marks) {
    if (!lm[name]) continue;
    const [x, y] = toMM(lm[name][0], lm[name][1]);
    g.fillStyle = col; g.strokeStyle = '#222'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.stroke();
    g.fillStyle = name === 'Gateway Arch' ? '#222' : '#fff';
    g.fillText(label, x, y + 0.5);
  }
  // player arrow
  g.save();
  g.translate(size / 2, size / 2);
  g.rotate(-heading);
  g.fillStyle = '#ffb000'; g.strokeStyle = '#1a1a1a'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 4); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
  g.restore();
  g.restore();
  // border + north
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3;
  g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 2, 0, 7); g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 11px Raleway, sans-serif'; g.textAlign = 'center';
  g.fillText('N', size / 2, 12);
}

// ---------------- touch controls ----------------
const touchMove = { x: 0, y: 0 };
let touchFire = false, touchAds = false;
function setupTouch() {
  if (!isTouch) return;
  document.body.classList.add('touch');
  const stick = $('stick'), knob = $('knob');
  let sid = null;
  const handle = (e) => {
    const r = stick.getBoundingClientRect();
    const t = [...e.changedTouches].find((t) => t.identifier === sid);
    if (!t) return;
    let dx = t.clientX - (r.left + r.width / 2), dy = t.clientY - (r.top + r.height / 2);
    const l = Math.hypot(dx, dy), max = r.width / 2;
    if (l > max) { dx *= max / l; dy *= max / l; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    touchMove.x = dx / max; touchMove.y = -dy / max;
  };
  stick.addEventListener('touchstart', (e) => { sid = e.changedTouches[0].identifier; handle(e); e.preventDefault(); });
  stick.addEventListener('touchmove', (e) => { handle(e); e.preventDefault(); });
  const end = (e) => { if ([...e.changedTouches].some((t) => t.identifier === sid)) { sid = null; touchMove.x = 0; touchMove.y = 0; knob.style.transform = ''; } };
  stick.addEventListener('touchend', end); stick.addEventListener('touchcancel', end);
  // look drag
  let lid = null, lx = 0, ly = 0;
  canvas.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lid = t.identifier; lx = t.clientX; ly = t.clientY; });
  canvas.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) if (t.identifier === lid) {
      const dx = t.clientX - lx, dy = t.clientY - ly; lx = t.clientX; ly = t.clientY;
      if (G.mode === 'foot') { G.yaw -= dx * 0.005; G.pitch = clamp(G.pitch - dy * 0.005, -1.45, 1.45); }
      else { G.carCamYaw = (G.carCamYaw || 0) - dx * 0.005; }
    }
    e.preventDefault();
  }, { passive: false });
  const bind = (id, down, up) => { const el = $(id); el.addEventListener('touchstart', (e) => { down(); e.preventDefault(); }); el.addEventListener('touchend', (e) => { up && up(); e.preventDefault(); }); };
  bind('tFire', () => (touchFire = true), () => (touchFire = false));
  bind('tAds', () => (touchAds = !touchAds));
  bind('tJump', () => { if (G.mode === 'foot') { if (player.onGround) { player.vy = 5.6; player.onGround = false; } } else G.keys.add('Space'); }, () => G.keys.delete('Space'));
  bind('tUse', () => toggleCar());
  bind('tReload', () => startReload());
  bind('tSwap', () => switchWeapon((curW + 1) % 3));
  bind('tPause', () => togglePause());
}

// ---------------- main loop ----------------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  if (G.world) {
    const wm = G.world.waterMat;
    if (wm.userData.shader) wm.userData.shader.uniforms.uTime.value += dt;
  }
  if (G.started && !G.paused && !G.dead) {
    G.time += dt;
    if (G.mode === 'foot') updateFoot(dt); else updateCar(dt);
    updateTraffic(dt);
    updateEnemies(dt);
    regen(dt);
  } else if (!G.started && G.world) {
    // cinematic orbit around the Arch on the start screen
    const t = clock.elapsedTime * 0.06;
    const r = 330;
    camera.position.set(-16.8 + Math.sin(t) * r - 120, 95 + Math.sin(t * 1.7) * 20, 9 + Math.cos(t) * r * 0.6);
    camera.lookAt(-16.8, 80, 9);
    camera.fov = 60; camera.updateProjectionMatrix();
  }
  updateEffects(dt);
  // sun shadow follows player
  if (G.world) {
    const px = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
    const pz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
    G.world.sun.target.position.set(px, 0, pz);
    G.world.sun.position.set(px - 420, 330, pz + 160);
  }
  if (G.started) updateHud(dt);
  renderer.render(scene, camera);
  window.__stlFrames = (window.__stlFrames || 0) + 1;
}

setupTouch();
load().catch((err) => {
  console.error(err);
  $('loading').textContent = 'Failed to load map data: ' + err.message;
});
animate();

// Debug/testing hook
window.__stl = {
  G, player, cars, enemies, teleport, startGame, setPaused, toggleCar, enterCar, exitCar, shoot,
  get fps() { return G.fps; },
  look(yaw, pitch) { G.yaw = yaw; G.pitch = pitch; },
  key(code, down) { if (down) G.keys.add(code); else G.keys.delete(code); },
  renderer, scene, camera,
};
