import * as THREE from 'three';
import { buildWorld, resolveCircle, rayBuildings, lineOfSight, pointInRing, solidAt, distToSeg, ROAD_KINDS_MAJOR } from './world.js';
import { Sfx } from './audio.js';
import { addPolish } from './polish.js';
import { addPass2, addLampHalos, addDetail, makePedestrians, updatePedestrians } from './pass2.js';
import { skyTexture } from './world.js';
import { addStreetscape, addHeroBuildings } from './pass4.js';
import { makeCarMesh3, envFor, envIntensity } from './pass3.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ---------------- renderer / scene ----------------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true; // tight sun frustum follows the player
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


// Downtown-core playable boundary
function clampBounds(o) {
  const b = G.data && G.data.bounds;
  if (!b) return;
  o.x = clamp(o.x, b.x0 + 6, b.x1 - 6);
  o.z = clamp(o.z, b.z0 + 6, b.z1 - 6);
}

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
  { name: 'BCM 14.5" AR-15', model: 'bcm', kind: 'rifle', dmg: 26, rpm: 750, mag: 30, reserve: 180, spread: 0.011, adsSpread: 0.0025, auto: true, pellets: 1, reload: 1.9, recoil: 0.011, range: 320, zoom: 22 },
  { name: 'Benelli M4', model: 'benelli', kind: 'shotgun', dmg: 15, rpm: 150, mag: 7, reserve: 42, spread: 0.065, adsSpread: 0.042, auto: false, pellets: 8, reload: 2.6, recoil: 0.055, range: 65, zoom: 18 },
  { name: 'S&W M&P 2.0', model: 'mp', kind: 'pistol', dmg: 30, rpm: 450, mag: 17, reserve: 102, spread: 0.008, adsSpread: 0.002, auto: false, pellets: 1, reload: 1.0, recoil: 0.018, range: 200, zoom: 16 },
  { name: 'Browning .30-06', model: 'browning', kind: 'rifle', dmg: 95, rpm: 50, mag: 4, reserve: 32, spread: 0.03, adsSpread: 0.0004, auto: false, pellets: 1, reload: 2.8, recoil: 0.06, range: 900, zoom: 58, scope: true, bolt: true },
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
  const M = (color, metalness = 0.6, roughness = 0.4) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const black = M(0x1a1c1f, 0.55, 0.42);
  const matte = M(0x23262a, 0.25, 0.75);
  const polymer = M(0x1d1f22, 0.05, 0.85);
  const steel = M(0x3b4046, 0.85, 0.28);
  const blued = M(0x1c2430, 0.9, 0.22);
  const woodTex = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g2 = c.getContext('2d');
    g2.fillStyle = '#7a4722'; g2.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const y0 = Math.random() * 256; g2.strokeStyle = Math.random() < 0.6 ? 'rgba(60,30,12,0.55)' : 'rgba(150,95,50,0.45)'; g2.lineWidth = 0.8 + Math.random() * 2.2;
      g2.beginPath(); g2.moveTo(0, y0); for (let x = 0; x <= 256; x += 16) g2.lineTo(x, y0 + Math.sin(x * 0.05 + i) * 3 + Math.sin(x * 0.013 + i * 2) * 6); g2.stroke();
    }
    for (let i = 0; i < 6; i++) { const x = Math.random() * 256, y = Math.random() * 256; const gr = g2.createRadialGradient(x, y, 1, x, y, 14); gr.addColorStop(0, 'rgba(40,20,8,0.6)'); gr.addColorStop(1, 'rgba(40,20,8,0)'); g2.fillStyle = gr; g2.fillRect(x - 14, y - 14, 28, 28); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const walnut = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xd9a880, metalness: 0.05, roughness: 0.38 });
  const walnutDark = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xa87850, metalness: 0.05, roughness: 0.45 });
  const redDot = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const box = (sx, sy, sz, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
  const cyl = (r, len, mat, x, y, z, seg = 14) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); g.add(m); return m; };
  const tube = (r, len, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14, 1, true), mat); m.rotation.x = Math.PI / 2; m.position.set(x, y, z); g.add(m); return m; };
  let muzzleZ = -0.8, sightY = 0.07;
  if (w.model === 'bcm') {
    // BCM 14.5" AR-15
    box(0.058, 0.075, 0.22, matte, 0, 0, -0.08);            // upper receiver
    box(0.056, 0.06, 0.2, matte, 0, -0.06, -0.07);           // lower receiver
    box(0.012, 0.03, 0.07, black, 0.032, 0.0, -0.05);        // ejection port cover
    box(0.02, 0.025, 0.05, black, 0, 0.045, 0.02);           // charging handle
    cyl(0.034, 0.27, matte, 0, 0.0, -0.32);                  // M-LOK handguard
    for (let i = 0; i < 4; i++) box(0.071, 0.012, 0.03, black, 0, -0.004, -0.23 - i * 0.06);
    box(0.012, 0.018, 0.25, black, 0.036, 0.0, -0.32);
    cyl(0.011, 0.2, steel, 0, 0.0, -0.55);                   // barrel
    cyl(0.017, 0.06, black, 0, 0.0, -0.67);                  // flash hider
    for (let i = 0; i < 3; i++) box(0.037, 0.004, 0.006, steel, 0, 0, -0.655 - i * 0.014);
    box(0.018, 0.05, 0.018, black, 0, 0.04, -0.43);          // front sight post base
    // curved 30-rd mag
    const mag = box(0.042, 0.17, 0.075, polymer, 0, -0.16, -0.12, 0.12);
    box(0.044, 0.05, 0.07, polymer, 0, -0.25, -0.135, 0.32);
    box(0.034, 0.1, 0.05, polymer, 0, -0.13, 0.0, -0.35);    // pistol grip
    box(0.05, 0.012, 0.07, black, 0, -0.1, -0.05);           // trigger guard
    cyl(0.02, 0.2, matte, 0, -0.005, 0.15);                  // buffer tube
    box(0.055, 0.085, 0.16, polymer, 0, -0.01, 0.2);         // collapsible stock
    box(0.058, 0.1, 0.025, black, 0, -0.015, 0.29);          // butt pad
    // top Picatinny rail (receiver + handguard) with cross slots
    box(0.022, 0.01, 0.62, black, 0, 0.04, -0.22);
    for (let i = 0; i < 16; i++) box(0.026, 0.006, 0.012, steel, 0, 0.047, 0.07 - i * 0.037);
    // M-LOK slots on both sides of the handguard
    for (const sx of [-0.035, 0.035]) for (let i = 0; i < 4; i++) box(0.003, 0.012, 0.034, black, sx, -0.006, -0.23 - i * 0.06);
    box(0.012, 0.03, 0.03, steel, 0.03, -0.01, 0.0);          // forward assist
    // holographic / red-dot optic
    box(0.03, 0.02, 0.08, black, 0, 0.048, -0.08);
    tube(0.024, 0.075, black, 0, 0.075, -0.08);
    box(0.05, 0.008, 0.08, black, 0, 0.1, -0.08);             // hood top
    for (const sx of [-0.025, 0.025]) box(0.004, 0.05, 0.08, black, sx, 0.076, -0.08); // hood sides
    const lensG = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16), new THREE.MeshPhysicalMaterial({ color: 0x88aacc, transparent: true, opacity: 0.18, roughness: 0.05, depthWrite: false })); lensG.position.set(0, 0.075, -0.043); g.add(lensG);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0032, 10), redDot); dot.position.set(0, 0.075, -0.0455); g.add(dot);
    const dotGlow = new THREE.Mesh(new THREE.CircleGeometry(0.007, 12), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); dotGlow.position.set(0, 0.075, -0.0452); g.add(dotGlow);
    muzzleZ = -0.71; sightY = 0.075;
  } else if (w.model === 'benelli') {
    // Benelli M4
    box(0.05, 0.07, 0.26, matte, 0, 0.005, -0.1);            // receiver
    box(0.008, 0.025, 0.07, steel, 0.027, 0.01, -0.08);
    cyl(0.015, 0.62, blued, 0, 0.028, -0.53);                // barrel
    cyl(0.014, 0.56, matte, 0, -0.012, -0.5);                // full-length mag tube
    cyl(0.017, 0.03, black, 0, -0.012, -0.785);
    box(0.052, 0.05, 0.2, polymer, 0, -0.012, -0.42);        // forend
    for (let i = 0; i < 5; i++) box(0.055, 0.004, 0.008, black, 0, -0.036, -0.35 - i * 0.035);
    for (let i = 0; i < 9; i++) for (const sx of [-0.027, 0.027]) box(0.003, 0.03, 0.007, black, sx, -0.012, -0.34 - i * 0.02); // ribbed polymer forend
    box(0.03, 0.012, 0.5, steel, 0, 0.045, -0.5);            // barrel rib
    box(0.034, 0.11, 0.05, polymer, 0, -0.085, 0.0, -0.4);   // pistol grip
    box(0.045, 0.012, 0.07, black, 0, -0.05, -0.05);
    cyl(0.018, 0.14, matte, 0, -0.005, 0.12);
    box(0.05, 0.08, 0.18, polymer, 0, -0.012, 0.2);          // collapsible stock
    box(0.054, 0.1, 0.025, black, 0, -0.015, 0.3);
    // ghost-ring rear sight + front bead
    tube(0.012, 0.012, black, 0, 0.058, -0.02);
    box(0.006, 0.018, 0.006, black, 0, 0.05, -0.8);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffe08a })); bead.position.set(0, 0.06, -0.8); g.add(bead);
    muzzleZ = -0.85; sightY = 0.058;
  } else if (w.model === 'mp') {
    // S&W M&P 2.0
    const slideGrp = new THREE.Group(); g.add(slideGrp);
    const sbox = (sx, sy, sz, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); slideGrp.add(m); return m; };
    sbox(0.034, 0.036, 0.21, matte, 0, 0.04, -0.08);          // slide
    for (let i = 0; i < 5; i++) sbox(0.036, 0.026, 0.004, black, 0, 0.04, 0.0 - i * 0.009);   // rear serrations
    for (let i = 0; i < 4; i++) sbox(0.036, 0.024, 0.003, black, 0, 0.04, -0.13 - i * 0.009); // front serrations
    sbox(0.012, 0.004, 0.1, steel, 0, 0.0585, -0.1);         // slide top flat
    g.userData.slide = slideGrp;
    box(0.032, 0.026, 0.2, polymer, 0, 0.008, -0.07);        // frame
    cyl(0.007, 0.02, steel, 0, 0.04, -0.19);                 // muzzle
    const grip = box(0.036, 0.13, 0.055, polymer, 0, -0.065, 0.005, -0.22);
    for (let i = 0; i < 4; i++) box(0.038, 0.006, 0.04, black, 0, -0.03 - i * 0.025, 0.0 + i * 0.006, -0.22);
    box(0.03, 0.012, 0.055, black, 0, -0.135, 0.02, -0.22);  // mag base
    box(0.03, 0.03, 0.012, black, 0, -0.03, -0.04);          // trigger guard front
    box(0.03, 0.008, 0.05, black, 0, -0.045, -0.065);
    // 3-dot sights (attached to the slide so they kick with it)
    const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
    sbox(0.022, 0.012, 0.01, black, 0, 0.063, 0.012);
    for (const x of [-0.007, 0.007]) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.0025, 6), white); d.position.set(x, 0.063, 0.0175); slideGrp.add(d); }
    sbox(0.006, 0.012, 0.012, black, 0, 0.063, -0.17);
    const fd = new THREE.Mesh(new THREE.CircleGeometry(0.0025, 6), white); fd.position.set(0, 0.063, -0.1635); slideGrp.add(fd);
    muzzleZ = -0.2; sightY = 0.063;
  } else {
    // Browning .30-06 bolt-action
    box(0.04, 0.045, 0.2, blued, 0, 0.012, -0.08);           // receiver
    cyl(0.012, 0.62, blued, 0, 0.014, -0.48);                // long blued barrel
    cyl(0.013, 0.02, steel, 0, 0.014, -0.79);
    // walnut stock: forend, grip, butt
    box(0.05, 0.045, 0.36, walnut, 0, -0.02, -0.34);
    box(0.046, 0.02, 0.34, walnutDark, 0, -0.045, -0.34);
    box(0.046, 0.06, 0.2, walnut, 0, -0.025, 0.06);
    box(0.044, 0.075, 0.07, walnut, 0, -0.06, 0.1, -0.45);   // grip
    box(0.046, 0.1, 0.22, walnut, 0, -0.03, 0.25, 0.06);     // butt
    box(0.048, 0.11, 0.02, black, 0, -0.035, 0.365);         // recoil pad
    box(0.03, 0.03, 0.1, walnutDark, 0, -0.012, -0.53);
    // bolt handle
    const bolt = cyl(0.006, 0.05, steel, 0.035, 0.0, -0.02); bolt.rotation.z = Math.PI / 2; bolt.rotation.x = 0;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), steel); knob.position.set(0.062, -0.012, -0.02); g.add(knob);
    box(0.03, 0.05, 0.012, blued, 0, -0.05, -0.03);          // trigger guard
    // scope
    for (const z of [-0.14, -0.02]) box(0.014, 0.035, 0.018, black, 0, 0.05, z);
    cyl(0.017, 0.26, black, 0, 0.078, -0.08);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.06, 16), black); bell.rotation.x = Math.PI / 2; bell.position.set(0, 0.078, -0.22); g.add(bell);
    const ocular = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.05, 16), black); ocular.rotation.x = Math.PI / 2; ocular.position.set(0, 0.078, 0.06); g.add(ocular);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.023, 16), new THREE.MeshStandardMaterial({ color: 0x2a4a6a, metalness: 0.9, roughness: 0.05 })); lens.position.set(0, 0.078, -0.2505); lens.rotation.y = Math.PI; g.add(lens);
    cyl(0.012, 0.025, black, 0, 0.1, -0.08);
    muzzleZ = -0.8; sightY = 0.078;
  }
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const flash2 = flash.clone(); flash2.rotation.z = Math.PI / 2;
  const flash3 = flash.clone(); flash3.rotation.z = Math.PI / 4; flash3.scale.set(0.7, 1.5, 1);
  const flashCore = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  const fg = new THREE.Group(); fg.add(flash, flash2, flash3, flashCore); fg.position.set(0, sightY * 0.2, muzzleZ); fg.visible = false;
  g.add(fg);
  g.userData.flash = fg;
  g.userData.muzzle = new THREE.Vector3(0, 0.012, muzzleZ);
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
  // Pass 3: sculpted PBR cars (see js/pass3.js)
  return makeCarMesh3(type, CAR_TYPES[type]);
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
  // Pass 5: better hostile silhouette — tapered torso, tactical vest with pouches, helmet, shoes, jointed limbs
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d1a, roughness: 0.8 });
  const shoeM = new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 0.6 });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.22, 0.66, 10), cloth); torso.scale.z = 0.62; torso.position.y = 1.16; g.add(torso);
  const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.26, 0.42, 10), dark); vest.scale.z = 0.66; vest.position.y = 1.22; g.add(vest);
  for (const px of [-0.13, 0, 0.13]) { const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.06), new THREE.MeshStandardMaterial({ color: 0x2e3026 })); pouch.position.set(px, 1.1, -0.2); g.add(pouch); }
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.24), pants); hips.position.y = 0.84; g.add(hips);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8), skin); neck.position.y = 1.52; g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), skin); head.scale.set(0.92, 1.08, 1); head.position.y = 1.66; g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 8, 0, Math.PI * 2, 0, Math.PI / 1.9), dark); helmet.position.y = 1.68; g.add(helmet);
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.04), new THREE.MeshStandardMaterial({ color: 0x222a30, metalness: 0.6, roughness: 0.2 })); goggles.position.set(0, 1.76, -0.13); g.add(goggles);
  const legs = [];
  for (const x of [-0.13, 0.13]) {
    const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.64, 2, 8), pants);
    l.geometry.translate(0, -0.4, 0);
    l.position.set(x, 0.82, 0); g.add(l); legs.push(l);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.26), shoeM); shoe.position.set(0, -0.78, -0.05); l.add(shoe);
  }
  for (const sx of [-0.32, 0.32]) { const sh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), cloth); sh.position.set(sx, 1.42, 0); g.add(sh); }
  const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.42, 2, 8), cloth); armR.rotation.x = Math.PI / 2 - 0.25; armR.position.set(0.26, 1.3, -0.26); g.add(armR);
  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.4, 2, 8), cloth); armL.rotation.x = Math.PI / 2 - 0.35; armL.rotation.y = 0.35; armL.position.set(-0.2, 1.28, -0.28); g.add(armL);
  const gloveR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), dark); gloveR.position.set(0.22, 1.29, -0.5); g.add(gloveR);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.72), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.5, roughness: 0.4 })); gun.position.set(0.2, 1.3, -0.55); g.add(gun);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.06), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })); mag.position.set(0.2, 1.18, -0.5); mag.rotation.x = 0.2; g.add(mag);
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
  G.polish = addPolish(scene, G.data, G.world);
  G.pass2 = addPass2(scene, G.data, G.world);
  if (window.__pass8) { // Pass 8: pools are created by addPass2, so upgrade their water after it runs
    const pm = [];
    scene.traverse((o) => { if (o.isMesh && o.material && o.material.color && Math.abs(o.position.x + 120) < 1 && Math.abs(o.position.y - 0.08) < 0.01 && o.geometry.type === 'BoxGeometry') {
      o.material.metalness = 0.9; o.material.roughness = 0.05; o.material.envMapIntensity = 1.8; o.material.color.set(0x6ea6c2); pm.push(o.material); } });
    window.__pass8.pools = pm.length; window.__pass8.poolMats = pm;
    const upd = window.__pass8.update;
    window.__pass8.update = (t) => { for (const m of pm) m.roughness = 0.05 + 0.035 * Math.sin(t * 1.7); };
  }
  G.pass2.halos = addLampHalos(scene, G.polish.lampPts);
  { // Pass 6: warm light pools on the asphalt under each streetlight (visible at night)
    const pts = G.polish.lampPts || [];
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const cx2 = cv.getContext('2d');
    const grd = cx2.createRadialGradient(64, 64, 2, 64, 64, 64); grd.addColorStop(0, 'rgba(255,214,140,0.95)'); grd.addColorStop(0.45, 'rgba(255,190,110,0.4)'); grd.addColorStop(1, 'rgba(255,180,100,0)');
    cx2.fillStyle = grd; cx2.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    const geo = new THREE.PlaneGeometry(13, 13); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const pools = new THREE.InstancedMesh(geo, mat, Math.max(1, pts.length));
    const m4 = new THREE.Matrix4();
    pts.forEach(([x, z, ry], i) => { m4.makeRotationY(ry || 0); const lx = x + Math.sin(ry || 0) * 2.0, lz = z + Math.cos(ry || 0) * 2.0; m4.setPosition(lx, 0.13, lz); pools.setMatrixAt(i, m4); });
    pools.renderOrder = 2; scene.add(pools);
    G.lampPools = pools;
  }
  G.detail = addDetail(scene, G.data, G.world);
  G.streetscape = addStreetscape(scene, G.data, G.world);
  G.hero = addHeroBuildings(scene, G.data, G.world);
  G.peds = makePedestrians(scene, G.data, 28);
  renderStars();
  chStart = 0;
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
  // Pass 3: procedural PMREM sky/skyline environment for PBR reflections
  scene.environment = envFor(renderer, 'day');
  scene.environmentIntensity = envIntensity('day');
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
  const want = Math.min(30, 12 + G.wave * 2 + G.heat * 2);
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
  if (c === 'KeyN') cycleTimeOfDay();
  if (c === 'KeyQ') toggleQuality();
  if (c === 'KeyM') { sfx.setMuted(!sfx.muted); toast(sfx.muted ? 'Sound off' : 'Sound on'); $('muteTag').textContent = sfx.muted ? '🔇 M' : '🔊 M'; }
  if (c === 'KeyT') toggleTeleport();
  if (G.paused || G.dead) return;
  if (c === 'KeyE' || c === 'KeyF') toggleCar();
  if (G.mode === 'foot') {
    if (c === 'KeyR') startReload();
    // Pass 6: accept both physical key codes and the typed character so 1-4 always switch weapons
    const wk = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(c) >= 0 ? ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(c) : ['1', '2', '3', '4'].indexOf(e.key);
    if (wk >= 0) switchWeapon(wk);
    if (c === 'Space') { e.preventDefault(); if (player.onGround) { player.vy = 5.6; player.onGround = false; } }
  } else {
    if (c === 'KeyH') { if (G.car && G.car.type === 'police') { G.sirenOn = !G.sirenOn; toast(G.sirenOn ? 'Siren on' : 'Siren off'); } else sfx.horn(); }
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
window.addEventListener('wheel', (e) => {
  if (!G.started || G.paused || G.dead || G.mode !== 'foot') return;
  const n = WEAPONS.length;
  switchWeapon((curW + (e.deltaY > 0 ? 1 : n - 1)) % n);
}, { passive: true });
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
  if (name === 'Busch Stadium') {
    // Clark Ave / Ballpark Village side, north of the stadium, looking south at the brick bowl
    best = { x: -806.5, z: 78.0 };
    if (!clearSpot(best.x, best.z, 1)) best = { x: -821.9, z: 91.6 };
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
  G.pitch = name === 'Gateway Arch' ? 0.25 : name === 'Busch Stadium' ? 0.12 : 0;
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
let swapAnim = 0, boltT = 0;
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
  if (reloading > 0 || swapAnim > 0 || boltT > 0) return;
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
  ejectShell();
  const gm = gunModels[curW];
  gm.userData.flash.visible = true;
  gm.userData.flash.rotation.z = Math.random() * 6.28;
  flashT = 0.045;
  muzzleLight.position.copy(camera.localToWorld(gm.position.clone().add(gm.userData.muzzle)));
  muzzleLight.intensity = 6;
  recoilKick += w.recoil;
  G.pitch += w.recoil * 0.6;
  if (gm.userData.slide) gm.userData.slideT = 1;
  if (w.bolt) { boltT = 60 / w.rpm * 0.8; if (a.mag > 0) setTimeout(() => sfx.reload(), 350); }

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
      const dmg = w.dmg * (head ? (w.scope ? 3 : 2.2) : 1);
      damageEnemy(hitE, dmg, dir);
      floatDamage(end, Math.round(dmg), head);
      burst(end, 0xb01818, 5, 2.5);
    } else if (hitCar) {
      burst(end, 0xffcc66, 5, 3);
    } else if (wallD <= w.range && bestD === wallD) {
      burst(end, 0xffd27a, 5, 4); burst(end, 0xcfc6b8, 3, 1.5);
    } else if (bestD >= w.range - 0.01 && dir.y < -0.05) {
      burst(end, 0xb8a88c, 4, 2);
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
  e.flash = 0.12;
  if (e.hp <= 0 && !e.dead) killEnemy(e, dir, 100);
}
function killEnemy(e, dir, pts) {
  e.dead = true;
  e.deadT = 0;
  G.kills++;
  G.score += pts;
  if (dir) { e.fallDir = Math.atan2(dir.x, dir.z); }
  if (WEAPONS[curW].scope && G.mode === 'foot' && pts === 100) G.scopeKills = (G.scopeKills || 0) + 1;
  if (Math.random() < 0.28) makePickup(e.x, e.z);
  addFeed(pts === 100 ? '+100' : `+${pts} roadkill`);
  killFeed(pts === 100 ? `${WEAPONS[curW].name}` : 'Roadkill', pts);
  onKill(pts);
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
  clampBounds(player.pos);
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
  const targetFov = 75 - (WEAPONS[curW].zoom || 25) * G.ads;
  camera.fov += (targetFov - camera.fov) * Math.min(1, 12 * dt);
  camera.updateProjectionMatrix();

  // ADS
  const adsTarget = G.adsHeld || touchAds ? 1 : 0;
  G.ads += (adsTarget - G.ads) * Math.min(1, 14 * dt);

  // viewmodel
  swapAnim = Math.max(0, swapAnim - dt);
  boltT = Math.max(0, boltT - dt);
  recoilKick *= Math.pow(0.0005, dt);
  swayX += (-mouseDX * 0.0006 - swayX) * Math.min(1, 10 * dt);
  swayY += (mouseDY * 0.0006 - swayY) * Math.min(1, 10 * dt);
  mouseDX = 0; mouseDY = 0;
  const hip = new THREE.Vector3(0.26, -0.24, -0.5);
  const adsP = new THREE.Vector3(0, WEAPONS[curW].model === 'mp' ? -0.063 : WEAPONS[curW].scope ? -0.078 : WEAPONS[curW].model === 'benelli' ? -0.058 : -0.075, -0.42);
  const p = hip.clone().lerp(adsP, G.ads);
  p.y += Math.sin(bobT * 2) * 0.008 * Math.min(1, sp / 4) * (1 - G.ads) - swapAnim * 0.6 - reloading * 0.0;
  p.x += Math.cos(bobT) * 0.006 * Math.min(1, sp / 4) * (1 - G.ads) + swayX * (1 - G.ads * 0.7);
  p.z += recoilKick * 1.2;
  if (reloading > 0) { const rp = Math.sin(Math.min(1, 1 - reloading / WEAPONS[curW].reload) * Math.PI); p.y -= 0.16 * rp; p.x += 0.06 * rp; }
  viewmodel.scale.setScalar(0.78);
  viewmodel.position.lerp(p, Math.min(1, 18 * dt));
  viewmodel.rotation.x = recoilKick * 2.5 + swayY * 0.8 - (reloading > 0 ? 0.55 * Math.sin(Math.min(1, 1 - reloading / WEAPONS[curW].reload) * Math.PI) : 0) - swapAnim * 1.2;
  viewmodel.rotation.y = swayX * 0.8;
  { const gmS = gunModels[curW]; if (gmS.userData.slide) { gmS.userData.slideT = Math.max(0, (gmS.userData.slideT || 0) - dt * 9); gmS.userData.slide.position.z = Math.sin(gmS.userData.slideT * Math.PI) * 0.035; } }
  viewmodel.position.y += Math.sin(G.time * 1.7) * 0.0025 * (1 - G.ads); // idle breathing sway
  viewmodel.rotation.z += Math.sin(G.time * 1.3) * 0.004 * (1 - G.ads);
  viewmodel.rotation.z = (reloading > 0 ? 0.6 * Math.sin(Math.min(1, 1 - reloading / WEAPONS[curW].reload) * Math.PI) : 0) + (boltT > 0 ? 0.35 * Math.sin((boltT / 0.9) * Math.PI) : 0);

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
    c.speed *= 0.8;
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
  clampBounds(c);
  // river: can't drive into water (simple: west bank ~ x>140 near arch; use polygon)
  if (inRiver(c.x, c.z)) { c.x -= fx * c.speed * dt * 1.5; c.z -= fz * c.speed * dt * 1.5; c.speed *= -0.3; }
  c.mesh.position.set(c.x, 0, c.z);
  c.mesh.rotation.y = c.heading;
  G.driven = (G.driven || 0) + Math.abs(c.speed) * dt;
  const rollTarget = -c.steer * c.speed * 0.012;
  c.roll = (c.roll || 0) + (rollTarget - (c.roll || 0)) * Math.min(1, 6 * dt);
  c.mesh.rotation.z = c.roll;
  if (hand && Math.abs(c.speed) > 7) {
    c.smokeT = (c.smokeT || 0) - dt;
    if (c.smokeT <= 0) { c.smokeT = 0.06; burst(new THREE.Vector3(c.x - fx * c.t.len * 0.35, 0.3, c.z - fz * c.t.len * 0.35), 0xd8d8d8, 2, 1.2); }
  }
  const wheels = c.mesh.userData.wheels;
  for (const w of wheels) { w.w.rotation.x -= (c.speed * dt) / (c.mesh.userData.wheelR || 0.36); if (w.front) w.pivot.rotation.y = c.steer; }
  for (const t of c.mesh.userData.tails || []) t.material.emissiveIntensity = (th < 0 || hand) ? 5.0 : (G.nightK > 0.5 ? 1.0 : 0.3);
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
  // Pass 6: smooth the collision pull-in distance so the chase cam doesn't jitter when brushing buildings
  const wantD = hitD < cl ? Math.max(1.5, hitD - 0.4) : cl;
  if (G.camD === undefined || G.camD > cl + 0.01) G.camD = wantD;
  G.camD += (wantD - G.camD) * Math.min(1, (wantD < G.camD ? 14 : 3) * dt);
  desired.copy(camTarget).addScaledVector(cd, Math.min(cl, G.camD));
  camera.position.lerp(desired, 1 - Math.exp(-7 * dt));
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
    clampBounds(c);
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = c.heading;
    for (const w of c.mesh.userData.wheels) w.w.rotation.x -= (c.speed * dt) / (c.mesh.userData.wheelR || 0.36);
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
  const scoped = G.mode === 'foot' && WEAPONS[curW].scope && G.ads > 0.75;
  $('scopeOverlay').style.display = scoped ? 'block' : 'none';
  viewmodel.visible = G.mode === 'foot' && !scoped;
  $('crosshair').style.opacity = scoped ? '0' : G.ads > 0.7 ? '0.25' : '1';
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
const MM_SCALE = 0.8; // pixels per meter in static map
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
  bind('tSwap', () => switchWeapon((curW + 1) % WEAPONS.length));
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
    updatePolice(dt);
    updateChallenges();
    updatePass2(dt);
    if (G.peds) updatePedestrians(G.peds, dt);
    if (window.__pass8) window.__pass8.update(G.time || 0); if (window.__poolMat8) window.__poolMat8.roughness = 0.05 + 0.035 * Math.sin((G.time || 0) * 1.7);
    if (streakPop > 0) { streakPop -= dt; if (streakPop <= 0) $('streak').style.opacity = '0'; }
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
  G, player, cars, enemies, teleport, startGame, setPaused, toggleCar, enterCar, exitCar, shoot, makeCar,
  get fps() { return G.fps; },
  look(yaw, pitch) { G.yaw = yaw; G.pitch = pitch; },
  key(code, down) { if (down) G.keys.add(code); else G.keys.delete(code); },
  renderer, scene, camera,
};

// ================= Polish pass 1: damage numbers, streaks, wanted heat, challenges =================
const dmgLayer = document.body;
function floatDamage(p, dmg, head) {
  const v = p.clone().project(camera);
  if (v.z > 1) return;
  const el = document.createElement('div');
  el.className = 'dmgnum' + (head ? ' head' : '');
  el.textContent = head ? `${dmg} HEADSHOT` : `${dmg}`;
  el.style.left = `${(v.x * 0.5 + 0.5) * window.innerWidth + rand(-10, 10)}px`;
  el.style.top = `${(-v.y * 0.5 + 0.5) * window.innerHeight}px`;
  dmgLayer.appendChild(el);
  setTimeout(() => el.remove(), 850);
}

let streak = 0, streakTimer = 0, streakPop = 0;
function onKill() {
  if (G.time - streakTimer < 4) streak++; else streak = 1;
  streakTimer = G.time;
  if (streak >= 2) {
    const names = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'QUAD KILL' };
    const label = names[streak] || 'KILLING SPREE';
    const bonus = streak * 25;
    G.score += bonus;
    const s = $('streak');
    s.textContent = `${label}  +${bonus}`;
    s.style.opacity = '1';
    streakPop = 1.6;
  }
  updateHeat();
}

// ---------- wanted / heat ----------
G.heat = 0;
const police = [];
function heatLevel() {
  const k = G.kills;
  return k >= 20 ? 5 : k >= 14 ? 4 : k >= 9 ? 3 : k >= 5 ? 2 : k >= 2 ? 1 : 0;
}
function renderStars() {
  const el = $('stars');
  let html = '';
  for (let i = 1; i <= 5; i++) html += `<span class="${i <= G.heat ? 'on' : 'off'}">★</span>`;
  el.innerHTML = html;
}
function updateHeat() {
  const h = heatLevel();
  if (h !== G.heat) {
    G.heat = h;
    renderStars();
    if (h > 0) toast(`Heat level ${h}★ — police are on the way`);
  }
  const want = Math.max(0, G.heat - 1);
  while (police.length < want) spawnPolice();
}
function spawnPolice() {
  const px = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
  const pz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
  let best = null;
  for (let i = 0; i < 80; i++) {
    const p = roadPts[Math.floor(Math.random() * roadPts.length)];
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d < 90 || d > 260) continue;
    if (!clearSpot(p.x, p.z, 2.5)) continue;
    best = p; break;
  }
  if (!best) return;
  const c = makeCar('police', best.x, best.z, Math.atan2(-(px - best.x), -(pz - best.z)));
  c.police = true;
  police.push(c);
}
let policeFireCd = 0;
function updatePolice(dt) {
  const px = G.mode === 'car' && G.car ? G.car.x : player.pos.x;
  const pz = G.mode === 'car' && G.car ? G.car.z : player.pos.z;
  policeFireCd -= dt;
  for (const c of police) {
    const dx = px - c.x, dz = pz - c.z;
    const d = Math.hypot(dx, dz);
    const want = Math.atan2(-dx, -dz);
    let diff = want - c.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const fx = -Math.sin(c.heading), fz = -Math.cos(c.heading);
    if (d > 16) {
      c.heading += clamp(diff, -1.8 * dt, 1.8 * dt);
      c.speed += (16 + G.heat * 1.5 - c.speed) * Math.min(1, 1.5 * dt);
    } else {
      c.speed *= Math.pow(0.2, dt);
      c.heading += clamp(diff, -1.2 * dt, 1.2 * dt);
      if (policeFireCd <= 0 && d < 45 && !G.dead) {
        policeFireCd = Math.max(0.35, 1.3 - G.heat * 0.15);
        const from = new THREE.Vector3(c.x, 1.2, c.z);
        const hit = Math.random() < 0.45;
        const to = new THREE.Vector3(px + (hit ? 0 : rand(-3, 3)), 1.2, pz + (hit ? 0 : rand(-3, 3)));
        addTracer(from, to, 0x6aa8ff, 0.9);
        sfx.enemyShot(d);
        if (hit) hurtPlayer(G.mode === 'car' ? 2 : 4);
      }
    }
    let nx = c.x + fx * c.speed * dt, nz = c.z + fz * c.speed * dt;
    // avoid other cars
    const res = resolveCircle(G.colliders, nx, nz, c.radius, 0.5);
    if (res.hit) c.heading += 1.5 * dt;
    c.x = res.x; c.z = res.z;
    clampBounds(c);
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = c.heading;
    for (const w of c.mesh.userData.wheels) w.w.rotation.x -= (c.speed * dt) / (c.mesh.userData.wheelR || 0.36);
    if (c.mesh.userData.lights) {
      const on = Math.floor(G.time * 6) % 2 === 0;
      c.mesh.userData.lights[0].visible = on; c.mesh.userData.lights[1].visible = !on;
    }
    // ramming the player on foot hurts a little
    if (G.mode === 'foot' && Math.abs(c.speed) > 6 && Math.hypot(player.pos.x - c.x, player.pos.z - c.z) < c.radius + 0.6) hurtPlayer(8 * dt * 10);
  }
}

// ---------- mini challenges ----------
const CHALLENGES = [
  { text: 'Eliminate 5 enemies', goal: 5, bonus: 250, get: () => G.kills },
  { text: 'Reach 3-Star Heat', goal: 3, bonus: 400, get: () => G.heat },
  { text: 'Drive past the Arch at 60+ MPH', goal: 1, bonus: 500, get: () => G.archSpeed ? 1 : 0 },
  { text: 'Take down 3 enemies with the Browning .30-06', goal: 3, bonus: 350, get: () => G.scopeKills || 0 },
  { text: 'Drive 1 km through downtown', goal: 1000, bonus: 300, get: () => Math.floor(G.driven || 0) },
];
let chIndex = 0, chStart = 0;
function challengeBase() { const ch = CHALLENGES[chIndex % CHALLENGES.length]; return ch.get(); }
function updateChallenges() {
  if (G.mode === 'car' && G.car) {
    const c = G.car;
    if (Math.abs(c.speed) * 2.237 >= 60 && Math.hypot(c.x + 16.8, c.z - 9) < 170) G.archSpeed = true;
  }
  const ch = CHALLENGES[chIndex % CHALLENGES.length];
  const prog = Math.max(0, ch.get() - chStart);
  const el = $('objective');
  if (prog >= ch.goal) {
    G.score += ch.bonus;
    toast(`Challenge complete: ${ch.text}  +${ch.bonus}`);
    sfx.pickup();
    chIndex++;
    chStart = challengeBase();
    return;
  }
  const label = ch.goal > 1 ? ` <b>${Math.min(prog, ch.goal)}/${ch.goal}</b>` : '';
  const html = `OBJECTIVE: ${ch.text}${label}`;
  if (el.innerHTML !== html) el.innerHTML = html;
}


// ================= Polish pass 2 =================
G.nightK = 0;

// ---------- shell casings ----------
const shells = [];
const shellGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6);
const shellMat = new THREE.MeshStandardMaterial({ color: 0xd4a843, metalness: 0.9, roughness: 0.3 });
function ejectShell() {
  if (shells.length > 40) { const s = shells.shift(); scene.remove(s); }
  const gm = gunModels[curW];
  const m = new THREE.Mesh(shellGeo, shellMat);
  const p = gm.localToWorld(new THREE.Vector3(0.05, 0.03, -0.1));
  m.position.copy(p);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  m.userData = { v: right.multiplyScalar(rand(1.5, 2.5)).add(new THREE.Vector3(0, rand(1.5, 2.2), 0)), life: 1.6, spin: rand(-20, 20) };
  scene.add(m);
  shells.push(m);
}
function updateShells(dt) {
  for (let i = shells.length - 1; i >= 0; i--) {
    const s = shells[i];
    s.userData.life -= dt;
    s.userData.v.y -= 9.8 * dt;
    s.position.addScaledVector(s.userData.v, dt);
    s.rotation.x += s.userData.spin * dt;
    if (s.position.y < 0.02) { s.position.y = 0.02; s.userData.v.multiplyScalar(0.3); s.userData.v.y = 0; }
    if (s.userData.life <= 0) { scene.remove(s); shells.splice(i, 1); }
  }
  for (const e of enemies) {
    if (e.flash > 0) {
      e.flash -= dt;
      if (!e.flashMats) { e.flashMats = []; e.mesh.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); e.flashMats.push(o.material); } }); }
      for (const m of e.flashMats) { m.emissive = m.emissive || new THREE.Color(); m.emissive.setHex(e.flash > 0 ? 0xaa2222 : 0x000000); }
    }
  }
}

// ---------- kill feed ----------
function killFeed(weapon, pts) {
  const el = $('killfeed');
  if (!el) return;
  const d = document.createElement('div');
  d.innerHTML = `<span>You</span> <i>${weapon}</i> <span>Enemy bot</span>`;
  el.prepend(d);
  while (el.children.length > 4) el.lastChild.remove();
  setTimeout(() => d.remove(), 4000);
}

// ---------- time of day ----------
const TOD = [
  { name: 'Golden Afternoon', sky: 'day', sun: 0xffd2a1, sunI: 2.4, hemiI: 0.85, hemiSky: 0xbfd6ff, hemiGround: 0x8a7a66, fog: 0xe9bfa0, night: 0, exposure: 1.05 },
  { name: 'Sunset', sky: 'sunset', sun: 0xff8a4a, sunI: 1.9, hemiI: 0.6, hemiSky: 0xc79ad0, hemiGround: 0x6a4a44, fog: 0xe08a6a, night: 0.35, exposure: 1.0 },
  { name: 'Night', sky: 'night', sun: 0x8fa6d8, sunI: 0.35, hemiI: 0.28, hemiSky: 0x3a4a80, hemiGround: 0x1a1a24, fog: 0x141a2c, night: 1, exposure: 1.0 },
];
let todIndex = 0;
let stars = null;
function makeStars() {
  const n = 900;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.48 + 0.05;
    const r = 3200;
    pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
    pos[i * 3 + 1] = Math.sin(e) * r;
    pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 14, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.9 }));
  stars.visible = false;
  scene.add(stars);
}
function applyTimeOfDay() {
  const t = TOD[todIndex];
  const w = G.world;
  w.sky.material.map = skyTexture(t.sky);
  w.sky.material.needsUpdate = true;
  w.sun.color.setHex(t.sun); w.sun.intensity = t.sunI;
  w.hemi.color.setHex(t.hemiSky); w.hemi.groundColor.setHex(t.hemiGround); w.hemi.intensity = t.hemiI;
  scene.fog.color.setHex(t.fog);
  renderer.toneMappingExposure = t.exposure;
  if (w.setBuildingNight) w.setBuildingNight(t.night);
  scene.environment = envFor(renderer, t.sky);
  scene.environmentIntensity = envIntensity(t.sky);
  if (G.detail && G.detail.setNight) G.detail.setNight(t.night);
  G.nightK = t.night;
  if (G.pass2) G.pass2.setNight(t.night);
  if (G.lampPools) G.lampPools.material.opacity = 0.85 * t.night;
  if (window.__pass8) window.__pass8.setNight(t.night);
  if (!stars) makeStars();
  stars.visible = todIndex === 2;
  const tag = $('todTag');
  if (tag) tag.textContent = t.name;
}
let qualityHigh = true;
function toggleQuality() {
  qualityHigh = !qualityHigh;
  renderer.shadowMap.enabled = qualityHigh;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, qualityHigh ? 1.75 : 1.0));
  scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.needsUpdate = true; }); } });
  const tag = $('qualityTag'); if (tag) tag.textContent = qualityHigh ? 'High' : 'Perf';
  toast(qualityHigh ? 'Quality: High (shadows on)' : 'Quality: Performance (shadows off)');
}

function cycleTimeOfDay() {
  todIndex = (todIndex + 1) % TOD.length;
  applyTimeOfDay();
  toast(TOD[todIndex].name);
}

// ---------- per-frame pass 2 updates ----------
let sirenPhase = 0;
function updatePass2(dt) {
  updateShells(dt);
  const night = G.nightK || 0;
  // car lights
  for (const c of cars) {
    const u = c.mesh.userData;
    if (u.heads) for (const h of u.heads) h.material.emissiveIntensity = 0.25 + night * 2.5;
    if (u.beam) u.beam.material.opacity = night * 0.10;
    if (c.ai && u.tails) for (const t of u.tails) t.material.emissiveIntensity = 0.3 + night * 0.8;
  }
  // police lights + siren
  sirenPhase += dt;
  let sirenActive = false;
  for (const c of cars) {
    const u = c.mesh.userData;
    if (!u.lights) continue;
    const active = c.police || (c === G.car && G.sirenOn);
    const blink = Math.floor(sirenPhase * 7) % 2 === 0;
    u.lights[0].visible = active ? blink : true;
    u.lights[1].visible = active ? !blink : true;
    if (u.policeGlow) {
      u.policeGlow[0].intensity = active && blink ? 6 : 0;
      u.policeGlow[1].intensity = active && !blink ? 6 : 0;
    }
    if (c.police && police.includes(c)) sirenActive = true;
    if (c === G.car && G.sirenOn) sirenActive = true;
  }
  sfx.siren(sirenActive && G.started && !G.paused);
}
