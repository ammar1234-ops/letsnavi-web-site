// The Onyx Model world: downtown Houston as the app's dark map, in 3D, for
// all five story scenes of the homepage. createWorld() builds the city once
// into one canvas (one WebGL context for the whole page); draw(scene, p) poses
// the camera and the scene's own layers at that scene's progress (0 to 1).
// story.js drives it from the scroll; tools/onyx/capture.html renders the
// still images with it.
//
// Colours are the live app's dark map (app.letsnavi.com, 5 Dec 2026,
// navi_atlas style): ground #333338, small streets #4C4C52, main streets
// #63615E, water #1A3A58, parks #284031, sky #0A0D14, horizon #161A22,
// buildings #292A2F to #363941 by height, smooth and matte. Pins are the
// app's: a black body with only the icon in the kind's colour; the one NAVI
// picks is red. Red #FF1238 is for that pin and the route only.

import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, Vector3, Vector2,
  BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial, MeshBasicMaterial,
  HemisphereLight, DirectionalLight, LatheGeometry, CircleGeometry, RingGeometry,
  PlaneGeometry, CylinderGeometry, SphereGeometry, CanvasTexture, Group,
  ShapeUtils, SRGBColorSpace, Shape, ExtrudeGeometry, Texture, LinearFilter,
} from './three.js';

export const COLORS = {
  red: 0xff1238, ground: 0x333338, minor: 0x4c4c52, major: 0x63615e,
  water: 0x1a3a58, park: 0x284031, sky: 0x0a0d14, horizon: 0x161a22,
  pin: 0x121318, rim: 0x8c8f99, food: 0xf0b35c, night: 0x9b78ec, shops: 0x7db2f2,
  outdoors: 0x6fe0d2, figure: 0x9b9ba1, window: 0x2e3037,
};
// The plan's three stops: dinner, jazz, dessert.
const STOP_KINDS = ['food', 'night', 'food'];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const span = (p, [a, b]) => clamp((p - a) / (b - a));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const lerp = (a, b, t) => a + (b - a) * t;
const D = Math.PI / 180;
const srgb = (hex) => new Color().setHex(hex, SRGBColorSpace);

// Each scene's timeline, as shares of its scroll.
export const T = {
  hero: { pin: [0.16, 0.32], route: [0.3, 0.74] },
  // How it works: six signals, one after another, then the route.
  how: { signals: [0.1, 0.76], route: [0.78, 0.96] },
  business: { drop: [0.0, 0.62], window: [0.46, 0.62], pin: [0.52, 0.66], walk: [0.6, 0.97] },
  final: { rise: [0.0, 0.78], globe: [0.6, 0.84] },
};
import { PHONE, STORY, phoneAt } from './timeline.js';
export { PHONE, STORY, phoneAt };

export const SIGNALS = ['Budget', 'Distance', 'Mood', 'Weather', 'Live Events', 'Open Now'];
export function signalAt(p) {
  const [a, b] = T.how.signals;
  if (p < a || p >= b) return -1;
  return Math.min(5, Math.floor(((p - a) / (b - a)) * 6));
}
// How strongly signal i's layer shows at p: in over the first fifth of its
// turn, out over the first fifth of the next one.
function signalOn(p, i) {
  const [a, b] = T.how.signals, w = (b - a) / 6, s = a + i * w;
  return Math.min(span(p, [s, s + w * 0.2]), 1 - span(p, [s + w, s + w * 1.2]));
}

// Flat ground shapes (parks, water) as one mesh.
function flatShapes(list, y, color) {
  const pos = [];
  for (const f of list) {
    const pts = [];
    for (let i = 0; i < f.length; i += 2) pts.push(new Vector2(f[i], f[i + 1]));
    for (const [a, b, c] of ShapeUtils.triangulateShape(pts, [])) {
      for (const k of [a, b, c]) pos.push(pts[k].x, y, pts[k].y);
    }
  }
  return layer(pos, color);
}

// Lines as flat ribbons on the ground. Each line is cut into short pieces so
// a route can be drawn piece by piece with drawRange.
function ribbons(list, width, y, step = 0) {
  const pos = [];
  const lengths = [];
  for (const f of list) {
    let pts = [];
    for (let i = 0; i < f.length; i += 2) pts.push([f[i], f[i + 1]]);
    if (step) pts = resample(pts, step);
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
      const d = Math.hypot(x1 - x0, z1 - z0) || 1;
      const nx = (-(z1 - z0) / d) * width / 2, nz = ((x1 - x0) / d) * width / 2;
      pos.push(
        x0 + nx, y, z0 + nz, x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz,
        x1 + nx, y, z1 + nz, x0 - nx, y, z0 - nz, x1 - nx, y, z1 - nz,
      );
      lengths.push(d);
    }
    // Round joints, so turns don't show a notch.
    if (!step) {
      for (const [x, z] of pts.slice(1, -1)) {
        const n = 8, r = width / 2;
        for (let k = 0; k < n; k++) {
          const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
          pos.push(x, y, z, x + Math.cos(a1) * r, y, z + Math.sin(a1) * r, x + Math.cos(a0) * r, y, z + Math.sin(a0) * r);
        }
      }
    }
  }
  const mesh = layer(pos, 0);
  mesh.userData.lengths = lengths;
  return mesh;
}

function resample(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
  }
  return out;
}

function layer(pos, color, opts = {}) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  return new Mesh(g, new MeshBasicMaterial({ color, side: 2, ...opts }));
}

// The app's building ramp by height (fill-extrusion-color), in sRGB.
const RAMP = [[0, 0x292a2f], [10, 0x2b2d32], [40, 0x2e3037], [120, 0x32343b], [300, 0x363941]];
function rampAt(h) {
  let i = 1;
  while (i < RAMP.length - 1 && h > RAMP[i][0]) i++;
  const [h0, c0] = RAMP[i - 1], [h1, c1] = RAMP[i];
  return srgb(c0).lerp(srgb(c1), clamp((h - h0) / (h1 - h0)));
}

// Buildings as one mesh, matte and smooth like the app's. No lights: each
// face is shaded by which way it faces (the app's map light comes from the
// top left of the screen), darker at its foot (the app's vertical gradient).
function buildings(list) {
  const pos = [], col = [];
  const L = new Vector2(-0.55, 0.83).normalize();
  for (const b of list) {
    const h = b[0];
    const base = rampAt(h);
    const roof = base.clone().multiplyScalar(1.18);
    const pts = [];
    for (let i = 1; i < b.length; i += 2) pts.push(new Vector2(b[i], b[i + 1]));
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      area += a.x * c.y - c.x * a.y;
    }
    const s = Math.sign(area) || 1;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      const dx = c.x - a.x, dz = c.y - a.y, d = Math.hypot(dx, dz) || 1;
      const n = new Vector2((s * dz) / d, (-s * dx) / d);
      const t = clamp(n.dot(L) * 0.5 + 0.5);
      const top = base.clone().multiplyScalar(0.72 + 0.5 * t);
      const foot = top.clone().multiplyScalar(0.78);
      const quad = [[a, 0], [c, 0], [c, h], [a, 0], [c, h], [a, h]];
      for (const [p, y] of quad) {
        pos.push(p.x, y, p.y);
        const k = y ? top : foot;
        col.push(k.r, k.g, k.b);
      }
    }
    for (const [i0, i1, i2] of ShapeUtils.triangulateShape(pts, [])) {
      for (const k of [i0, i1, i2]) {
        pos.push(pts[k].x, h, pts[k].y);
        col.push(roof.r, roof.g, roof.b);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: 2 }));
}

// The app's pin: a drop standing on its tip. A black body with a grey rim and
// the icon in the kind's colour; the one NAVI picks has the red body.
function pin(height, kind, picked = false) {
  const R = height * 0.36, cy = height - R;
  const pts = [new Vector2(0, 0)];
  const a0 = Math.asin(R / cy);
  for (let k = 1; k <= 6; k++) {
    const t = k / 6, y = t * (cy - R * Math.sin(a0));
    pts.push(new Vector2(y * Math.tan(a0), y));
  }
  for (let k = 0; k <= 16; k++) {
    const a = -a0 + (k / 16) * (Math.PI / 2 + a0);
    pts.push(new Vector2(Math.cos(a) * R + 0.0001, cy + Math.sin(a) * R));
  }
  const g = new Group();
  const body = new Mesh(new LatheGeometry(pts, 32), new MeshLambertMaterial({ color: picked ? COLORS.red : COLORS.pin }));
  // The rim is opaque: a see-through one would draw after (over) the icon.
  const rim = new Mesh(new CircleGeometry(R * 1.06, 40), new MeshBasicMaterial({ color: picked ? 0xb00d27 : 0x5a5c66 }));
  const icon = new Mesh(new CircleGeometry(R * 0.42, 32), new MeshBasicMaterial({ color: picked ? 0xffffff : COLORS[kind] }));
  g.add(rim, body, icon);
  g.userData = { body, rim, icon, head: cy, R };
  for (const [m, o] of [[rim, 10], [body, 11], [icon, 12]]) { m.material.depthTest = false; m.renderOrder = o; }
  return g;
}

function disc(r, color, opacity = 1) {
  const m = new Mesh(new CircleGeometry(r, 48), new MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
  m.rotation.x = -Math.PI / 2;
  return m;
}
function ring(r0, r1, color, opacity) {
  const m = new Mesh(new RingGeometry(r0, r1, 96), new MeshBasicMaterial({ color, transparent: true, opacity }));
  m.rotation.x = -Math.PI / 2;
  return m;
}
function onTop(mesh, order = 10) {
  mesh.traverse((m) => { if (m.material) { m.material.depthTest = false; m.renderOrder = order; } });
  return mesh;
}

// A soft round light on the ground (the live event), drawn once into a texture.
function softDisc(r, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const tex = new CanvasTexture(c);
  const m = new Mesh(new PlaneGeometry(r * 2, r * 2), new MeshBasicMaterial({ map: tex, color, transparent: true, opacity: 0, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

// A thin veil of slanted rain lines, seen from above (Weather).
function rainVeil(size) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.strokeStyle = 'rgba(200,210,230,0.55)';
  x.lineWidth = 1.2;
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const px = rnd() * 256, py = rnd() * 256, l = 10 + rnd() * 16;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px - l * 0.35, py + l); x.stroke();
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = 1000; // RepeatWrapping
  tex.repeat.set(size / 160, size / 160);
  const m = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 9;
  return m;
}

// A small figure: no face, no detail. A body and a head.
function figure() {
  const g = new Group();
  const mat = new MeshLambertMaterial({ color: COLORS.figure, transparent: true, opacity: 1 });
  const body = new Mesh(new CylinderGeometry(0.26, 0.34, 1.3, 12), mat);
  body.position.y = 0.65;
  const head = new Mesh(new SphereGeometry(0.21, 12, 10), mat);
  head.position.y = 1.55;
  g.add(body, head);
  g.userData.mat = mat;
  return g;
}

// A phone, drawn in its own pass over the city (so no building ever cuts
// through it): a matte graphite body and the app's screen. Height 1.04.
function roundRect(w, h, r) {
  const sh = new Shape();
  sh.moveTo(-w / 2 + r, -h / 2);
  sh.lineTo(w / 2 - r, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  sh.lineTo(w / 2, h / 2 - r); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  sh.lineTo(-w / 2 + r, h / 2); sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  sh.lineTo(-w / 2, -h / 2 + r); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return sh;
}
function phoneModel() {
  const g = new Group();
  const body = new Mesh(
    new ExtrudeGeometry(roundRect(0.49, 1.04, 0.075), { depth: 0.04, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 4, curveSegments: 10 }),
    new MeshLambertMaterial({ color: 0x1b1c21 }),
  );
  body.geometry.translate(0, 0, -0.02);
  // The screen's rounded corners, as an alpha mask.
  const c = document.createElement('canvas');
  c.width = 182; c.height = 394;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(0, 0, c.width, c.height, 22); x.fill();
  const screen = new Mesh(new PlaneGeometry(0.455, 0.985), new MeshBasicMaterial({ color: 0xffffff, alphaMap: new CanvasTexture(c), transparent: true }));
  screen.position.z = 0.0335;
  g.add(body, screen);
  g.userData.screen = screen;
  return g;
}

// shift: moves the picture across the frame, as shares of its width and height,
// so a still can leave room for the words (the live scenes never shift).
export function createWorld(canvas, data, { maxPixelRatio = 1.75, shift = [0, 0] } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(COLORS.sky);

  const scene = new Scene();
  scene.fog = new Fog(COLORS.horizon, 1500, 3600);

  scene.add(disc(9000, COLORS.ground));
  const small = ribbons(data.s, 7, 0.2);
  small.material.color.set(COLORS.minor);
  const main = ribbons(data.m, 10, 0.25);
  main.material.color.set(COLORS.major);
  scene.add(small, main);
  scene.add(flatShapes(data.p, 0.1, COLORS.park));
  scene.add(flatShapes(data.w, 0.15, COLORS.water));
  const river = ribbons(data.r, 30, 0.15);
  river.material.color.set(COLORS.water);
  scene.add(river);
  scene.add(buildings(data.b));

  scene.add(new HemisphereLight(0xffffff, 0x222226, 1.7));
  const sun = new DirectionalLight(0xffffff, 1.3);
  sun.position.set(-300, 500, 400);
  scene.add(sun);

  // The walk.
  const route = onTop(ribbons([data.route], 9, 0.6, 4));
  route.material.color.set(COLORS.red);
  scene.add(route);
  const pieces = route.userData.lengths.length;
  const routePts = [];
  for (let i = 0; i < data.route.length; i += 2) routePts.push([data.route[i], data.route[i + 1]]);
  const along = (x, z) => {
    let best = 0, bd = Infinity, acc = 0;
    for (let i = 0; i < routePts.length; i++) {
      if (i) acc += Math.hypot(routePts[i][0] - routePts[i - 1][0], routePts[i][1] - routePts[i - 1][1]);
      const d = Math.hypot(routePts[i][0] - x, routePts[i][1] - z);
      if (d < bd) { bd = d; best = acc; }
    }
    return best;
  };
  const routeLen = along(...routePts[routePts.length - 1]);
  const stopShare = data.stops.map(([x, z]) => along(x, z) / routeLen);

  const you = onTop(disc(6, 0xffffff));
  you.position.set(data.you[0], 0.8, data.you[1]);
  const youRing = onTop(ring(10, 11.5, 0xffffff, 0.35));
  youRing.position.set(data.you[0], 0.8, data.you[1]);
  scene.add(you, youRing);

  // The plan's stops: NAVI's pick (the first) in red, the other two black.
  const stopPins = data.stops.map(([x, z], i) => {
    const p = pin(i ? 46 : 70, STOP_KINDS[i], i === 0);
    p.position.set(x, 0, z);
    scene.add(p);
    return p;
  });
  const pickRing = onTop(ring(18, 21, COLORS.red, 0.6));
  pickRing.position.set(data.stops[0][0], 0.9, data.stops[0][1]);
  scene.add(pickRing);

  // How it works: places NAVI weighs, the signal layers.
  const KINDS = ['food', 'night', 'shops', 'outdoors', 'food', 'night', 'shops', 'food'];
  const doors = data.doors;
  const candidates = doors.slice(4, 22).map((d, i) => {
    const p = pin(34, KINDS[i % KINDS.length]);
    p.position.set(d[0] + d[2] * 6, 0, d[1] + d[3] * 6);
    p.userData.out = [0, 2, 1, 3, 2, 5, 0, 1, 4, 3, 2, 5, 1, 0, 4, 3, 5, 2][i]; // the signal that rules it out
    scene.add(p);
    return p;
  });
  const [ux, uz] = data.you;
  const reach = onTop(ring(640, 646, 0xffffff, 0), 8);
  reach.position.set(ux, 1, uz);
  const reachFill = onTop(disc(640, 0xffffff, 0.001), 7);
  reachFill.position.set(ux, 0.9, uz);
  const veil = rainVeil(3200);
  veil.position.set(ux, 60, uz);
  const event = onTop(softDisc(150, COLORS.night), 8);
  event.position.set(data.stops[1][0], 1, data.stops[1][1]);
  const lit = doors.slice(0, 14).map((d) => {
    const m = new Mesh(new PlaneGeometry(10, 7), new MeshBasicMaterial({ color: COLORS.food, transparent: true, opacity: 0 }));
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.atan2(d[2], d[3]);
    m.position.set(d[0] + d[2] * 4.5, 1.2, d[1] + d[3] * 4.5);
    onTop(m, 8);
    scene.add(m);
    return m;
  });
  scene.add(reach, reachFill, veil, event);

  // Businesses: one storefront, its window, its pin above, people walking in.
  const [sx, sz, nx, nz, sw, sh] = doors[0];
  const tx = -nz, tz = nx; // along the wall
  const shopWin = new Mesh(new PlaneGeometry(Math.min(sw * 0.5, 10), 2.9), new MeshBasicMaterial({ color: COLORS.window }));
  shopWin.position.set(sx + nx * 0.35 + tx * 3.2, 2.4, sz + nz * 0.35 + tz * 3.2);
  shopWin.rotation.y = Math.atan2(nx, nz);
  const shopDoor = new Mesh(new PlaneGeometry(1.8, 2.8), new MeshBasicMaterial({ color: 0x1a1b1f }));
  shopDoor.position.set(sx + nx * 0.4 - tx * 2.6, 1.4, sz + nz * 0.4 - tz * 2.6);
  shopDoor.rotation.y = shopWin.rotation.y;
  const shopPin = pin(5, 'food');
  shopPin.position.set(sx + nx * 2.5 + tx * 2, 5.6, sz + nz * 2.5 + tz * 2);
  scene.add(shopWin, shopDoor, shopPin);
  const walkers = Array.from({ length: 7 }, (_, k) => {
    const f = figure();
    const side = -1; // from the far end of the street, toward the camera
    f.userData.path = [
      [sx + nx * 6.5 + tx * side * (26 + k * 7), sz + nz * 6.5 + tz * side * (26 + k * 7)],
      [sx + nx * 6.5 + tx * side * (1.2 + (k % 3) * 0.6), sz + nz * 6.5 + tz * side * (1.2 + (k % 3) * 0.6)],
      [sx + nx * 0.6 - tx * 2.6, sz + nz * 0.6 - tz * 2.6],
    ];
    f.userData.start = k * 0.045;
    scene.add(f);
    return f;
  });

  // Where the cameras look.
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of routePts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const C = new Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const camera = new PerspectiveCamera(34, 1, 10, 6000);
  const look = new Vector3();
  let portrait = false;

  // Puts the camera around a target: turned az from the south toward the
  // west, raised el, dist away (degrees and metres).
  function orbit(target, az, el, dist, lookUp = 0) {
    const d = dist * (portrait ? 1.4 : 1);
    camera.position.set(Math.sin(az * D) * Math.cos(el * D), Math.sin(el * D), Math.cos(az * D) * Math.cos(el * D)).multiplyScalar(d).add(target);
    look.copy(target).y += lookUp;
    camera.up.set(0, 1, 0);
    if (el > 88.5) camera.up.set(-Math.sin(az * D), 0, -Math.cos(az * D));
    camera.lookAt(look);
    camera.near = Math.max(0.5, d * 0.01);
    camera.far = Math.max(6000, d * 3);
    camera.updateProjectionMatrix();
    scene.fog.near = Math.max(d * 0.85, 260);
    scene.fog.far = Math.max(d * 2.1, 1300);
  }

  const show = (list, on) => list.forEach((m) => { m.visible = on; });
  const pinScale = (p, t) => {
    p.visible = t > 0.001;
    p.userData.t = Math.max(t, 0.001);
    p.userData.body.scale.set(1, p.userData.t, 1);
  };
  const allStory = [route, you, youRing, pickRing, ...stopPins, ...candidates, reach, reachFill, veil, event, ...lit, shopWin, shopDoor, shopPin, ...walkers];

  // Icons face the camera.
  function faceIcons(list) {
    for (const p of list) {
      if (!p.visible) continue;
      const { icon, rim, head, R, t = 1 } = p.userData;
      const dir = camera.position.clone().sub(p.position).normalize();
      for (const [m, k] of [[rim, 0.9], [icon, 1.05]]) {
        m.quaternion.copy(camera.quaternion);
        m.position.set(dir.x * R * k, head * t + dir.y * R * k, dir.z * R * k);
        m.scale.setScalar(t);
      }
    }
  }

  const state = { scene: 'hero', p: 0 };
  const SCENES = {
    hero(p) {
      const t = ease(p);
      orbit(C, -38 + 20 * t, lerp(10, 72, t), lerp(1700, 1900, t), 170 * (1 - t));
      show([route, you, youRing, pickRing, ...stopPins], true);
      const pinT = easeOut(span(p, T.hero.pin));
      pinScale(stopPins[0], pinT);
      pickRing.visible = pinT > 0;
      pickRing.material.opacity = 0.6 * pinT;
      const r = span(p, T.hero.route);
      route.geometry.setDrawRange(0, Math.round(r * pieces) * 6);
      stopPins.slice(1).forEach((s, i) => pinScale(s, easeOut(span(r, [stopShare[i + 1] - 0.04, stopShare[i + 1] + 0.02]))));
      faceIcons(stopPins);
    },
    problem(p) {
      const t = ease(p);
      orbit(C, -18 + 14 * t, lerp(38, 58, t), lerp(2100, 2700, t), 0);
    },
    how(p) {
      const t = ease(p);
      // In a wide frame the words sit on the left, so the walk sits right of the middle.
      orbit(portrait ? C : new Vector3(C.x - 330, 0, C.z), 0, 89.9, lerp(1950, 1800, t));
      show([you, youRing, reach, reachFill, veil, event, ...lit, ...candidates], true);
      // Places come in with Budget and drop out one by one as each signal rules them out.
      const into = span(p, [T.how.signals[0], T.how.signals[0] + 0.05]);
      const sig = signalAt(p), fin = span(p, [T.how.route[0] - 0.04, T.how.route[0]]);
      for (const c of candidates) {
        const gone = sig > c.userData.out || p >= T.how.signals[1] ? 1 : 0;
        pinScale(c, easeOut(into) * (1 - gone) * (1 - fin));
      }
      reach.material.opacity = 0.55 * signalOn(p, 1);
      reachFill.material.opacity = 0.05 * signalOn(p, 1);
      veil.material.opacity = 0.5 * signalOn(p, 3);
      veil.material.map.offset.set(p * 3, -p * 9);
      event.material.opacity = 0.55 * signalOn(p, 4);
      lit.forEach((m) => { m.material.opacity = 0.9 * signalOn(p, 5); });
      const r = span(p, T.how.route);
      route.visible = r > 0;
      route.geometry.setDrawRange(0, Math.round(r * pieces) * 6);
      stopPins.forEach((s, i) => pinScale(s, easeOut(span(r, [stopShare[i] - 0.04, stopShare[i] + 0.02]))));
      pickRing.visible = false;
      faceIcons([...candidates, ...stopPins]);
    },
    business(p) {
      // From high over the district down into the street, ending on the
      // pavement a little way along it, looking back at the shop front:
      // along the street, so no building stands in the way.
      const t = ease(span(p, T.business.drop));
      const az = Math.atan2(nx, nz);
      const high = new Vector3(sx + Math.sin(az - 0.5) * 760, 560, sz + Math.cos(az - 0.5) * 760);
      const back = portrait ? 50 : 30;
      const low = new Vector3(sx + nx * 12 + tx * back, 4.5, sz + nz * 12 + tz * back);
      const f = Math.pow(1 - t, 2.4);
      camera.position.copy(low).lerp(high, f);
      look.set(sx + nx * 2, lerp(0, portrait ? 8 : 4.2, t), sz + nz * 2);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      const d = camera.position.distanceTo(look);
      camera.near = Math.max(0.5, d * 0.01);
      camera.far = 6000;
      camera.updateProjectionMatrix();
      scene.fog.near = Math.max(d * 0.85, 260);
      scene.fog.far = Math.max(d * 2.1, 1300);
      show([shopWin, shopDoor, shopPin, ...walkers], true);
      const warm = span(p, T.business.window);
      shopWin.material.color.copy(srgb(COLORS.window).lerp(srgb(0xe8b066), warm * 0.62));
      const pinT = span(p, T.business.pin);
      pinScale(shopPin, 1);
      shopPin.userData.icon.material.color.copy(srgb(0x55575f).lerp(srgb(COLORS.food), pinT));
      const w = span(p, T.business.walk);
      for (const f of walkers) {
        const [a, b, c] = f.userData.path;
        const k = clamp((w - f.userData.start) / 0.62);
        const s = ease(k);
        // Along the pavement, then a turn in through the door.
        const [x, z] = s < 0.72
          ? [lerp(a[0], b[0], s / 0.72), lerp(a[1], b[1], s / 0.72)]
          : [lerp(b[0], c[0], (s - 0.72) / 0.28), lerp(b[1], c[1], (s - 0.72) / 0.28)];
        f.position.set(x, 0, z);
        f.userData.mat.opacity = 1 - span(s, [0.9, 1]);
        f.visible = s < 1;
      }
      faceIcons([shopPin]);
    },
    final(p) {
      const t = ease(span(p, T.final.rise));
      const [lx, lz] = data.stops[2];
      const target = new Vector3(lerp(lx, C.x, t), 0, lerp(lz, C.z, t));
      // Street, district, city: the height grows by the same factor each step.
      const dist = 420 * Math.pow(9000 / 420, t);
      orbit(target, lerp(-60, -20, t), lerp(30, 80, t), dist, lerp(60, 0, t));
    },
  };

  // The phone's own little world: its camera never moves, so the phone holds
  // its place on screen while the city moves behind it.
  const phoneScene = new Scene();
  const phoneCam = new PerspectiveCamera(30, 1, 0.1, 100);
  phoneCam.position.set(0, 0, 10);
  const phone = phoneModel();
  phoneScene.add(phone, new HemisphereLight(0xffffff, 0x303038, 1.6));
  const key = new DirectionalLight(0xffffff, 1.6);
  key.position.set(-4, 6, 8);
  phoneScene.add(key);
  let media = null, mediaTex = null;
  // A paused video seeked by the scroll: its texture is refreshed on every draw.
  function setMedia(el) {
    if (el === media) {
      if (el && el.tagName === 'VIDEO' && el.readyState >= 2 && !el.seeking) mediaTex.needsUpdate = true;
      return;
    }
    media = el;
    if (mediaTex) mediaTex.dispose();
    // three sizes a texture by width/height, which a video element leaves at 0.
    if (el && el.tagName === 'VIDEO') { el.width = el.videoWidth; el.height = el.videoHeight; }
    mediaTex = !el ? null : new Texture(el);
    if (mediaTex) {
      mediaTex.colorSpace = SRGBColorSpace; mediaTex.generateMipmaps = false; mediaTex.minFilter = LinearFilter;
      mediaTex.needsUpdate = true;
    }
    const m = phone.userData.screen.material;
    m.map = mediaTex; m.color.set(mediaTex ? 0xffffff : 0x0b0b0d); m.needsUpdate = true;
  }
  // Rises in small and turned, opens up to full size facing you, and holds
  // nearly still while the recording plays, so the screen reads clearly;
  // then lowers out. Large: 84% of the height on a wide screen, 74% on a phone.
  const soft = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function posePhone(name, p) {
    const [a, b] = PHONE[name];
    const inT = soft(span(p, [a, a + 0.1])), outT = b < 1 ? soft(span(p, [b - 0.08, b])) : 0;
    const s = Math.max(0, phoneAt(name, p));
    const H = 2 * 10 * Math.tan(15 * D), Wv = H * phoneCam.aspect;
    const size = H * (portrait ? 0.74 : 0.84) * lerp(0.72, 1, inT) * lerp(1, 0.85, outT);
    phone.scale.setScalar(size / 1.04);
    phone.position.set(
      portrait ? 0 : Wv * 0.2,
      (portrait ? -H * 0.085 : -H * 0.045) - (1 - inT) * H * 0.75 - outT * H * 0.9,
      0,
    );
    phone.rotation.set(
      lerp(0.5, 0.02, inT) + 0.35 * outT,
      lerp(portrait ? -0.55 : -0.7, portrait ? -0.03 : -0.08, inT) + (portrait ? 0.03 : 0.06) * s,
      lerp(0.12, 0, inT),
    );
    return inT > 0.001 && outT < 0.999;
  }

  let w = 1, h = 1;
  function resize(width, height) {
    w = width; h = height;
    portrait = h > w * 1.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = portrait ? 42 : 34;
    phoneCam.aspect = w / h;
    phoneCam.updateProjectionMatrix();
    if (shift[0] || shift[1]) camera.setViewOffset(w, h, -shift[0] * w, -shift[1] * h, w, h);
    camera.updateProjectionMatrix();
  }

  // q: the city story's progress; p: the whole scene's (for the phone).
  // media: the scene's recording (a video) or its poster (an image).
  renderer.autoClear = false;
  function draw(name, q, p = q, el = null) {
    state.scene = name; state.p = q;
    show(allStory, false);
    SCENES[name](q);
    renderer.clear();
    renderer.render(scene, camera);
    if (PHONE[name] && posePhone(name, p)) {
      setMedia(el);
      renderer.clearDepth();
      renderer.render(phoneScene, phoneCam);
    }
  }

  // Screen positions for the words that follow the city: the plan's stops
  // (hero, how) and the storefront (business).
  const v = new Vector3();
  const toScreen = (x, y, z) => {
    v.set(x, y, z).project(camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, front: v.z < 1 };
  };
  function anchors() {
    const { scene: name, p } = state;
    if (name === 'hero' || name === 'how') {
      const r = span(p, T[name].route);
      return data.stops.map(([x, z], i) => ({
        ...toScreen(x, stopPins[i].userData.head * 1.25 + 4, z),
        shown: r >= stopShare[i] - 0.002 && (name === 'how' || i > 0 || span(p, T.hero.pin) >= 1),
      }));
    }
    if (name === 'business') return [{ ...toScreen(shopPin.position.x, shopPin.position.y + 24, shopPin.position.z), shown: span(p, T.business.pin) > 0.5 }];
    return [];
  }

  return { resize, draw, anchors, renderer, canvas, camera };
}
