// The page is the road. Text is painted on it (plain DOM), the blue line is the course,
// and this file draws the runners over both: one instanced figure in raw WebGL2, lit by a
// sun that climbs as you scroll. Pull a runner out and a new one runs in to take the slot.

const $ = (s) => document.querySelector(s);
const canvas = $('#race');
const line = $('#route-line');
const probe = $('#vh');
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/* ---------- the course ---------- */

const STEP = 6; // px between samples down the page
let W = 0, H = 0; // H is 100vh, which stays put while a phone's address bar slides
let docH = 0, mobile = false, size = 0;
let course = null; // x, spread and distance for every STEP of page height

function buildCourse() {
  W = document.documentElement.clientWidth;
  H = probe.offsetHeight;
  mobile = W <= 760;
  size = mobile ? 62 : clamp(W * 0.066, 74, 118);
  docH = document.body.offsetHeight;
  const pts = [];
  for (const el of document.querySelectorAll('[data-route]')) {
    const top = el.getBoundingClientRect().top + scrollY;
    const spec = mobile ? el.dataset.routeM : el.dataset.route;
    for (const p of spec.split(';')) {
      const [pos, x, spread] = p.split(':');
      const [, y, vh] = pos.match(/^([\d.]+)([+-][\d.]+)?$/); // "1+.2" is the bottom edge plus 20% of the window
      pts.push({ y: top + y * el.offsetHeight + (vh || 0) * H, x: x * W, w: mobile ? +spread : spread * clamp(W / 1440, 0.6, 1.5) });
    }
  }
  const first = pts[0], last = pts.at(-1);
  pts.unshift({ y: -320, x: first.x - W * 0.08, w: first.w });
  pts.push({ y: docH + 320, x: last.x, w: last.w });

  const n = Math.ceil((docH + 640) / STEP) + 1;
  const raw = new Float32Array(n), xs = new Float32Array(n), ws = new Float32Array(n), ds = new Float32Array(n);
  // Slope at each point, flat at turns, so sweeps run through without a kink
  const m = pts.map((p, i) => {
    if (!i || i === pts.length - 1) return 0;
    const a = (p.x - pts[i - 1].x) / Math.max(1, p.y - pts[i - 1].y), b = (pts[i + 1].x - p.x) / Math.max(1, pts[i + 1].y - p.y);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  for (let i = 0, k = 0; i < n; i++) {
    const y = -320 + i * STEP;
    while (k < pts.length - 2 && y > pts[k + 1].y) k++;
    const a = pts[k], b = pts[k + 1];
    const h = Math.max(1, b.y - a.y), t = clamp((y - a.y) / h, 0, 1), u = 1 - t;
    raw[i] = a.x * (1 + 2 * t) * u * u + m[k] * h * t * u * u + b.x * t * t * (3 - 2 * t) - m[k + 1] * h * t * t * u;
    ws[i] = lerp(a.w, b.w, smooth(t));
  }
  // Round the corners
  const R = Math.round((mobile ? 42 : 72) / STEP);
  for (let i = 0; i < n; i++) {
    let sum = 0, weight = 0;
    for (let j = -R; j <= R; j++) { const w = R + 1 - Math.abs(j); sum += raw[clamp(i + j, 0, n - 1)] * w; weight += w; }
    xs[i] = sum / weight;
    ds[i] = i ? ds[i - 1] + Math.hypot(xs[i] - xs[i - 1], STEP) : 0;
  }
  course = { xs, ws, ds, n, length: ds[n - 1] };

  let d = '';
  for (let i = 0; i < n; i += 2) d += `${i ? 'L' : 'M'}${xs[i].toFixed(1)} ${(-320 + i * STEP).toFixed(0)}`;
  line.setAttribute('d', d);
}

function at(s) {
  const { xs, ws, ds, n } = course;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ds[m] <= s) lo = m; else hi = m; }
  const t = clamp((s - ds[lo]) / (ds[hi] - ds[lo] || 1), 0, 1);
  const dx = xs[hi] - xs[lo], len = Math.hypot(dx, STEP);
  return { x: lerp(xs[lo], xs[hi], t), y: -320 + (lo + t) * STEP, w: lerp(ws[lo], ws[hi], t), tx: dx / len, ty: STEP / len };
}

/* ---------- the pack ---------- */

const TOPS = ['#ff5a4f', '#fffdf5', '#ffd23e', '#17114a', '#12a28a', '#ff8fc4', '#fffdf5', '#ff7a2f'].map(rgb);
const SHORTS = ['#17114a', '#2a2560', '#fffdf5', '#c2324a'].map(rgb);
const SKINS = ['#f3c7a5', '#dba27a', '#b87850', '#8a5436', '#5d3826', '#e9b48d'].map(rgb);
const FRESH = rgb('#2430f0'); // replacements wear the colour of the line
const frac = (v) => v - Math.floor(v);

let runners = [];
let desired = 0;

function fillPack() {
  const gap = mobile ? 46 : 34;
  desired = Math.min(420, Math.round(course.length / gap));
  runners = Array.from({ length: desired }, (_, i) => {
    const r = (k) => frac(Math.sin((i + 1) * k) * 43758.5453);
    return {
      slot: (i + (r(12.9) - 0.5) * 0.7) / desired, // share of the course, so a resize keeps order
      lane: frac(i * 0.618034 + r(3.1) * 0.15) * 2 - 1,
      seed: r(78.2), phase: r(39.4) * 6.283, scale: lerp(0.92, 1.08, r(5.7)),
      top: TOPS[Math.floor(r(17.3) * TOPS.length)],
      short: SHORTS[Math.floor(r(23.1) * SHORTS.length)],
      skin: SKINS[Math.floor(r(31.7) * SKINS.length)],
      state: 'run', t: 0, lag: 0, side: 0, amp: 1, x: 0, y: -9999,
    };
  });
  report();
}

const count = $('#count');
function report() {
  const n = runners.filter((r) => r.state === 'run').length;
  count.textContent = n === desired ? `All ${desired} runners on course` : `${n} of ${desired}, replacement on the way`;
}

function pull(r) {
  if (!r || r.state !== 'run') return;
  if (paused) { r.top = FRESH; report(); draw(); return; }
  r.state = 'out'; r.t = 0; r.dir = r.lane > 0 || (!mobile && r.x < W / 2) ? 1 : -1;
  if (r.x > W * 0.85) r.dir = -1;
  report();
}

function step(dt) {
  const speed = size * 1.55;
  distance = (distance + speed * dt) % course.length;
  for (const r of runners) {
    if (r.state === 'out') {
      // Slows down, steps off the course, stops
      r.t += dt;
      const k = clamp(r.t / 1.5, 0, 1);
      r.amp = 1 - smooth(k);
      r.lag += speed * smooth(k) * dt;
      r.side += r.dir * size * 1.1 * (1 - k) * dt;
      if (r.t > 2.1) {
        r.state = 'in'; r.t = 0; r.side = 0; r.amp = 1;
        r.lag = Math.max(size * 6, 420);
        r.top = FRESH; r.skin = SKINS[Math.floor(Math.random() * SKINS.length)];
      }
    } else if (r.state === 'in') {
      // Sprints from behind until the slot is filled
      r.t += dt;
      r.amp = 1.25;
      r.lag -= Math.max(size * 0.5, r.lag * 1.5) * dt;
      if (r.lag <= 0) { r.lag = 0; r.amp = 1; r.state = 'run'; report(); }
    }
    r.phase += dt * (6.4 + r.seed * 0.7) * (r.state === 'in' ? 1.45 : 1) * (r.state === 'out' ? r.amp : 1);
  }
}

/* ---------- one figure, built from tapered capsules ---------- */

const SKIN = 0, TOP = 1, SHORT = 2, HAIR = 3, WHITE = 4;
const TRUNK = 0, THIGH = 1, SHIN = 2, ARM = 3, FOREARM = 4;

function figure() {
  const v = [], idx = [];
  // From a to b with radii ra, rb; flat squashes depth
  const capsule = (part, side, slot, a, b, ra, rb, flat = 1, seg = 10) => {
    const base = v.length / 9, rings = [];
    const ax = b.map((c, i) => c - a[i]);
    const L = Math.hypot(...ax) || 1e-5, u = ax.map((c) => c / L);
    const ref = Math.abs(u[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let e1 = cross(u, ref); const l1 = Math.hypot(...e1); e1 = e1.map((c) => c / l1);
    const e2 = cross(u, e1);
    for (let i = 0; i <= 3; i++) { const t = -Math.PI / 2 + (i / 3) * Math.PI / 2; rings.push([a, ra * Math.cos(t), ra * Math.sin(t), Math.sin(t), Math.cos(t)]); }
    for (let i = 0; i <= 3; i++) { const t = (i / 3) * Math.PI / 2; rings.push([b, rb * Math.cos(t), rb * Math.sin(t), Math.sin(t), Math.cos(t)]); }
    for (const [c, r, off, na, nr] of rings) for (let j = 0; j < seg; j++) {
      const t = (j / seg) * 6.28318, cs = Math.cos(t), sn = Math.sin(t);
      const p = [0, 1, 2].map((k) => c[k] + u[k] * off + (e1[k] * cs + e2[k] * sn * flat) * r);
      const nn = [0, 1, 2].map((k) => u[k] * na + (e1[k] * cs + e2[k] * sn / flat) * nr);
      v.push(...p, ...nn, part, side, slot);
    }
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) {
      const p = base + i * seg + j, q = base + i * seg + ((j + 1) % seg);
      idx.push(p, q, p + seg, q, q + seg, p + seg);
    }
  };
  // Trunk is measured from the hip, limbs from their own joint
  capsule(TRUNK, 0, SHORT, [0, 0.0, 0], [0, 0.05, 0], 0.092, 0.092, 0.8);
  capsule(TRUNK, 0, TOP, [0, 0.08, 0], [0, 0.27, 0.005], 0.088, 0.112, 0.7, 12);
  capsule(TRUNK, 0, WHITE, [0, 0.13, 0.066], [0, 0.2, 0.072], 0.05, 0.05, 0.25, 8); // race bib
  capsule(TRUNK, 0, SKIN, [0, 0.34, 0.005], [0, 0.42, 0.015], 0.036, 0.034);
  capsule(TRUNK, 0, SKIN, [0, 0.45, 0.02], [0, 0.475, 0.02], 0.064, 0.07);
  capsule(TRUNK, 0, HAIR, [0, 0.485, -0.004], [0, 0.505, 0.0], 0.074, 0.072);
  for (const s of [-1, 1]) {
    capsule(THIGH, s, SHORT, [0, 0, 0], [0, -0.1, 0], 0.066, 0.064);
    capsule(THIGH, s, SKIN, [0, -0.1, 0], [0, -0.25, 0], 0.052, 0.04);
    capsule(SHIN, s, SKIN, [0, 0, 0], [0, -0.23, 0], 0.042, 0.026);
    capsule(SHIN, s, WHITE, [0, -0.255, -0.02], [0, -0.262, 0.085], 0.034, 0.028, 1, 8);
    capsule(ARM, s, SKIN, [0, 0, 0], [0, -0.16, 0], 0.036, 0.028);
    capsule(FOREARM, s, SKIN, [0, 0, 0], [0, -0.15, 0], 0.028, 0.026);
  }
  return { v: new Float32Array(v), idx: new Uint16Array(idx) };
}

const VS = `#version 300 es
layout(location=0) in vec3 pos; layout(location=1) in vec3 nrm; layout(location=2) in vec3 meta;
layout(location=3) in vec4 place;  // screen x, screen y, yaw, phase
layout(location=4) in vec3 body;   // size, stride, seed
layout(location=5) in vec3 cTop; layout(location=6) in vec3 cShort; layout(location=7) in vec3 cSkin;
uniform vec2 view; uniform vec3 sun; uniform bool shadow;   // sun: ground direction and length of shadows
out vec3 vCol; out vec3 vNrm;
const float SE = .78, CE = .626;   // camera elevation
vec3 rx(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x, c*p.y+s*p.z, -s*p.y+c*p.z); }
vec3 rz(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(c*p.x-s*p.y, s*p.x+c*p.y, p.z); }
void main(){
  int part = int(meta.x+.5), slot = int(meta.z+.5); float side = meta.y, amp = body.y;
  float ph = place.w + (side > 0. ? 3.14159 : 0.);
  vec3 p = pos, n = nrm;
  float lean = -.13*amp;
  vec3 hip = vec3(0., .54 + .035*amp*abs(sin(place.w)) - .02*amp, 0.);
  if (part == ${THIGH} || part == ${SHIN}) {
    float a = amp*(.72*sin(ph) + .22), k = amp*(.3 + 1.05*pow(.5+.5*cos(ph+.45), 1.4));
    vec3 j = hip + vec3(side*.052, 0., 0.);
    if (part == ${SHIN}) { j += rx(vec3(0.,-.25,0.), a); a -= k; }
    p = j + rx(p, a); n = rx(n, a);
  } else if (part == ${ARM} || part == ${FOREARM}) {
    float a = -amp*.75*sin(ph) - .12*amp, bend = mix(.15, 1.65, min(amp,1.)), out_ = side*mix(.1,.24,min(amp,1.));
    vec3 j = hip + rx(vec3(side*.128, .3, 0.), lean);
    if (part == ${FOREARM}) { j += rz(rx(vec3(0.,-.16,0.), a), out_); a += bend; out_ = -side*.3*amp; }
    p = j + rz(rx(p, a), out_); n = rz(rx(n, a), out_);
  } else {
    float tw = amp*.16*sin(place.w), c=cos(tw), s=sin(tw);
    if (pos.y < .4) { p.xz = mat2(c,-s,s,c)*p.xz; n.xz = mat2(c,-s,s,c)*n.xz; }
    p = hip + rx(p, lean); n = rx(n, lean);
  }
  float c = cos(place.z), s = sin(place.z);
  p = vec3(c*p.x + s*p.z, p.y, -s*p.x + c*p.z)*body.x;
  n = vec3(c*n.x + s*n.z, n.y, -s*n.x + c*n.z);
  if (shadow) { p.xz += sun.xy*sun.z*max(p.y,0.); p.y = 0.; }
  vec2 q = place.xy + vec2(p.x, p.z*SE - p.y*CE);
  float depth = (place.y/SE + p.z)*CE + p.y*SE;
  gl_Position = vec4(q.x/view.x*2.-1., 1.-q.y/view.y*2., -depth/(view.y*2.+800.), 1.);
  vec3 hair = mix(vec3(.09,.06,.12), vec3(.42,.22,.12), step(.68, body.z));
  vCol = slot==0 ? cSkin : slot==1 ? cTop : slot==2 ? cShort : slot==3 ? hair : vec3(1.,.99,.96);
  vNrm = n;
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vNrm; uniform vec3 sun; uniform bool shadow; uniform vec4 shade; uniform vec3 warm; out vec4 o;
void main(){
  if (shadow) { o = vec4(shade.rgb*shade.a, shade.a); return; }
  vec3 n = normalize(vNrm), L = normalize(vec3(-sun.x*sun.z, 1.1, -sun.y*sun.z));
  float lit = smoothstep(-.05, .3, dot(n, L));
  o = vec4(mix(vCol*vec3(.56,.5,.82), min(vCol*warm, 1.), lit), 1.);
}`;

/* ---------- drawing ---------- */

let gl, U = {}, inst, instBuf, indexCount = 0, distance = 0;
let paused = false; // always starts running; the Pause button stops it
const FLOATS = 16;

function setupGL() {
  gl = canvas.getContext('webgl2', { alpha: true, antialias: true, stencil: true, premultipliedAlpha: true });
  if (!gl) return false;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(sh)); return false; }
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  for (const u of ['view', 'sun', 'shadow', 'shade', 'warm']) U[u] = gl.getUniformLocation(prog, u);

  const { v, idx } = figure();
  indexCount = idx.length;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
  [0, 1, 2].forEach((l) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 36, l * 12); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

  inst = new Float32Array(420 * FLOATS);
  instBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
  let off = 0;
  [4, 3, 3, 3, 3].forEach((n, i) => {
    gl.enableVertexAttribArray(3 + i);
    gl.vertexAttribPointer(3 + i, n, gl.FLOAT, false, FLOATS * 4, off * 4);
    gl.vertexAttribDivisor(3 + i, 1);
    off += n;
  });
  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return true;
}

// The canvas is part of the page, not fixed to the screen: phones scroll the page without
// waiting for scripts, and a fixed layer would slide off the line. It is taller than the
// window and hops ahead only when scrolling is about to run past its edge.
let canvasTop = 0, canvasH = 0, margin = 0;

function resizeCanvas() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  margin = Math.round(H * (mobile ? 0.6 : 0.25));
  canvasH = Math.min(docH, H + margin * 2);
  canvas.style.height = `${canvasH}px`;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(canvasH * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
  placeCanvas(scrollY - margin);
}

function placeCanvas(y) {
  canvasTop = Math.round(clamp(y, 0, docH - canvasH));
  canvas.style.transform = `translateY(${canvasTop}px)`;
}

let lastScroll = 0;
function followScroll() {
  const y = clamp(scrollY, 0, Math.max(0, docH - H)), down = y >= lastScroll;
  lastScroll = y;
  const above = y - canvasTop, below = canvasTop + canvasH - y - H;
  const ahead = down ? below : above, behind = down ? above : below;
  const atEnd = down ? canvasTop + canvasH >= docH : canvasTop <= 0;
  if (behind < 0 || (ahead < margin * 0.5 && !atEnd)) placeCanvas(y - margin * (down ? 0.5 : 1.5));
}

// Shadow direction, shadow length and warmth from first light to full morning
const DAY = [
  [0.95, -0.32, 2.5, 1.04, 0.98, 1.08],
  [0.9, -0.44, 1.9, 1.1, 1.0, 0.96],
  [0.62, -0.78, 1.25, 1.1, 1.04, 0.9],
  [0.3, -0.95, 0.75, 1.05, 1.04, 1.0],
];
function light(p) {
  const f = clamp(p, 0, 1) * (DAY.length - 1), i = Math.min(DAY.length - 2, Math.floor(f));
  return DAY[i].map((c, k) => lerp(c, DAY[i + 1][k], f - i));
}

// Same stops as the road in style.css, for the browser's own bars
const ROAD = [[0, '#a9b0fa'], [0.09, '#c9aef0'], [0.24, '#ff9fa8'], [0.4, '#ff9d7d'], [0.56, '#ffb155'], [0.72, '#ffcb4d'], [0.86, '#ffe08a'], [1, '#c5ecdf']].map(([p, c]) => [p, rgb(c)]);
const theme = $('meta[name=theme-color]');
let shade = '';
function tintBrowser() {
  const p = clamp(scrollY / Math.max(1, docH - H), 0, 1);
  const i = Math.max(1, ROAD.findIndex(([q]) => q >= p)), [a, ca] = ROAD[i - 1], [b, cb] = ROAD[i];
  const c = '#' + ca.map((v, k) => Math.round(lerp(v, cb[k], (p - a) / (b - a)) * 255).toString(16).padStart(2, '0')).join('');
  if (c === shade) return;
  shade = theme.content = c;
  document.documentElement.classList.toggle('far', p > 0.5);
}

function draw() {
  followScroll();
  tintBrowser();
  const top = canvasTop;
  let n = 0;
  for (const r of runners) {
    let s = r.slot * course.length + distance - r.lag;
    s = ((s % course.length) + course.length) % course.length;
    const c = at(s);
    const sway = Math.sin(r.phase * 0.11 + r.seed * 9) * 0.12;
    const off = (r.lane + sway) * c.w + r.side;
    r.x = c.x + c.ty * off;
    r.y = c.y - c.tx * off * 0.78;
    const y = r.y - top;
    if (y < -size * 1.5 || y > canvasH + size * 3) continue;
    inst.set([r.x, y, Math.atan2(c.tx, c.ty / 0.78), r.phase, size * r.scale, r.amp, r.seed, ...r.top, ...r.short, ...r.skin], n * FLOATS);
    n++;
  }
  const day = light(scrollY / Math.max(1, docH - H));
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  if (!n) return;
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, n * FLOATS);
  gl.uniform2f(U.view, W, canvasH);
  gl.uniform3f(U.sun, day[0], day[1], day[2]);
  gl.uniform3f(U.warm, day[3], day[4], day[5]);
  gl.uniform4f(U.shade, 0.14, 0.09, 0.42, 0.36);

  // Shadows first. The stencil keeps overlapping ones from getting darker.
  gl.uniform1i(U.shadow, 1);
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
  gl.drawElementsInstanced(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0, n);
  gl.uniform1i(U.shadow, 0);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST);
  gl.drawElementsInstanced(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0, n);
}

/* ---------- input ---------- */

function nearest(x, y) {
  let best = null, d = size * 0.42;
  for (const r of runners) {
    if (r.state !== 'run') continue;
    const k = Math.hypot(r.x - x, (r.y - scrollY - size * 0.32 - y) * 0.75);
    if (k < d) { d = k; best = r; }
  }
  return best;
}

function start() {
  buildCourse();
  if (!setupGL()) return; // the page and the line still stand on their own
  resizeCanvas();
  fillPack();
  $('.try').hidden = false;

  const pause = $('#pause');
  const setPaused = (p) => {
    paused = p;
    pause.firstChild.data = p ? 'Start' : 'Pause';
    pause.classList.toggle('start', p);
  };
  setPaused(paused);
  pause.hidden = false;
  pause.addEventListener('click', () => setPaused(!paused));
  $('#pull').addEventListener('click', () => {
    const seen = runners.filter((r) => r.state === 'run' && r.y - scrollY > H * 0.25 && r.y - scrollY < H * 0.75);
    pull(seen[Math.floor(Math.random() * seen.length)]);
  });
  addEventListener('click', (e) => { if (!e.target.closest('a,button') && !String(getSelection())) pull(nearest(e.clientX, e.clientY)); });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') document.body.classList.toggle('on-runner', !!nearest(e.clientX, e.clientY));
  }, { passive: true });

  let last = performance.now(), drawnAt = -1, dirty = true;
  const relayout = () => {
    if (W === document.documentElement.clientWidth && H === probe.offsetHeight && docH === document.body.offsetHeight) return;
    const wasMobile = mobile;
    buildCourse(); resizeCanvas();
    if (wasMobile !== mobile) fillPack();
    dirty = true;
  };
  new ResizeObserver(relayout).observe(document.body);
  addEventListener('resize', relayout);

  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) step(dt);
    if (!paused || dirty || drawnAt !== scrollY) { draw(); drawnAt = scrollY; dirty = false; }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

document.fonts.ready.then(start);
