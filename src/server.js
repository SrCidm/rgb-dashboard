// RGB Dashboard: local web server + effects engine driving any RGB hardware OpenRGB supports.
// Usage: node src/server.js [--port 7777] [--openrgb-host 127.0.0.1] [--openrgb-port 6742] [--read-only] [--data <dir>]
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const engine = require('./engine');
const { DeviceManager } = require('./devices');
const { sensors, startSensors } = require('./sensors');
const helpers = require('./helpers');

const arg = (name, fb) => { const i = process.argv.indexOf('--' + name); return i > 0 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) : fb; };
const PORT = +arg('port', process.env.PORT || 7777);
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MAX_FPS = 30, KEEPALIVE_MS = 3000;

// ======================= state =======================
let { state, presets } = config.load();
if (arg('openrgb-host')) state.openrgb.host = arg('openrgb-host');
if (arg('openrgb-port')) state.openrgb.port = +arg('openrgb-port');
const devices = new DeviceManager({ readOnly: !!arg('read-only', false) });

const rt = {
  sensors,
  audio: { peak: 0, env: 0, max: 0.1, avg: 0, beat: 0, lastBeat: 0 },
  screen: { target: [0, 0, 0], cur: [0, 0, 0] },
  pomo: { running: false, phase: 'work', remaining: null, endsAt: 0, flashUntil: 0 },
  alertActive: false,
  firedRules: new Set(),
  identifyUntil: 0, identifyLegend: [],
  flash: { id: null, until: 0 },
  measure: null,               // { id, n, max }
  install: { running: false, done: false, ok: null, log: '' },   // OpenRGB install via winget
};
const IDENTIFY_COLORS = [[255, 0, 0], [0, 255, 0], [0, 80, 255], [255, 200, 0], [255, 0, 255], [0, 255, 255], [255, 255, 255], [255, 90, 0]];
const IDENTIFY_NAMES = ['Rojo', 'Verde', 'Azul', 'Amarillo', 'Magenta', 'Cian', 'Blanco', 'Naranja'];

function applyPatch(patch) {
  state = config.withDefaults({ ...state, ...patch });
  config.saveState(state);
  helpers.syncHelpers(state.mode, rt);
}
const speedFactor = () => Math.pow(1.35, (state.speed || 5) - 5);

// ======================= outputs =======================
/** Enabled outputs whose device is present, with the zone they drive and the LED count to render. */
function liveOutputs() {
  const list = [];
  let index = 0;
  for (const o of state.outputs) {
    if (!o.enabled) continue;
    const dev = devices.byKey(o.deviceKey), zone = dev && dev.zones[o.zone];
    const n = zone ? (zone.resizable ? o.leds : zone.leds) : o.leds;
    list.push({ o, dev, zone, n, index: index++ });
  }
  return list;
}

// ======================= pomodoro / schedule / audio =======================
function pomoAction(action) {
  const p = rt.pomo, now = Date.now(), dur = (ph) => (ph === 'work' ? state.pomodoro.work : state.pomodoro.rest) * 60000;
  if (p.remaining == null) p.remaining = dur(p.phase);
  if (action === 'start' && !p.running) { p.running = true; p.endsAt = now + p.remaining; }
  if (action === 'pause' && p.running) { p.running = false; p.remaining = Math.max(0, p.endsAt - now); }
  if (action === 'reset') { p.running = false; p.phase = 'work'; p.remaining = dur('work'); }
  if (action === 'skip') { p.phase = p.phase === 'work' ? 'rest' : 'work'; p.remaining = dur(p.phase); if (p.running) p.endsAt = now + p.remaining; p.flashUntil = now + 2000; }
}
function pomoTick(now) {
  const p = rt.pomo;
  if (p.running && now >= p.endsAt) {
    p.phase = p.phase === 'work' ? 'rest' : 'work';
    p.remaining = (p.phase === 'work' ? state.pomodoro.work : state.pomodoro.rest) * 60000;
    p.endsAt = now + p.remaining; p.flashUntil = now + 2500;
  }
}
const pomoView = () => {
  const p = rt.pomo, total = (p.phase === 'work' ? state.pomodoro.work : state.pomodoro.rest) * 60000;
  return { running: p.running, phase: p.phase, remaining: p.running ? Math.max(0, p.endsAt - Date.now()) : (p.remaining ?? total), total };
};
function scheduleTick() {
  const d = new Date(), hhmm = d.toTimeString().slice(0, 5), day = d.toDateString();
  for (const r of state.schedule || []) {
    if (!r.enabled || r.time !== hhmm) continue;
    const key = `${day}|${r.id}`;
    if (rt.firedRules.has(key)) continue;
    rt.firedRules.add(key);
    if (r.action === 'off') { if (state.mode !== 'off') applyPatch({ lastOnMode: state.mode, mode: 'off' }); }
    else if (r.action === 'on') { if (state.mode === 'off') applyPatch({ mode: state.lastOnMode || 'rainbow' }); }
    else if (r.action === 'preset') { const p = presets.find(x => x.name === r.preset); if (p) applyPatch(p.state); }
  }
}
function updateAudio(now) {
  const a = rt.audio, sens = state.music.sensitivity || 5;
  a.max = Math.max(a.peak, a.max * 0.997, 0.02);
  let norm = Math.max(0, Math.min(1, a.peak / a.max));
  norm = Math.pow(norm, 1.6 - sens * 0.12);
  a.env = norm > a.env ? norm : a.env * 0.86;
  if (norm > a.avg * 1.35 && norm > 0.35 && now - a.lastBeat > 200) { a.beat++; a.lastBeat = now; }
  a.avg = a.avg * 0.94 + norm * 0.06;
}

// ======================= render loop =======================
let virtualT = 0, lastTick = Date.now(), sendsThisSecond = 0, sendRate = 0, lastPreview = [];
setInterval(() => { sendRate = sendsThisSecond; sendsThisSecond = 0; }, 1000).unref();

function tick() {
  const now = Date.now();
  virtualT += (now - lastTick) * speedFactor(); lastTick = now;
  const reactive = ['music', 'screen'].includes(state.mode);
  setTimeout(tick, 1000 / (reactive ? MAX_FPS : Math.max(1, Math.min(MAX_FPS, +state.fps || MAX_FPS))));
  pomoTick(now);
  if (state.mode === 'music') updateAudio(now);
  if (state.mode === 'screen') rt.screen.cur = engine.lerp(rt.screen.cur, rt.screen.target, 0.2);
  rt.alertActive = !!(state.alert.enabled && sensors.gpuTemp != null && sensors.gpuTemp >= state.alert.threshold);

  const preview = [];
  const frames = new Map();                         // deviceIndex -> Map(zoneIndex -> colors)
  const put = (di, zi, colors) => { if (!frames.has(di)) frames.set(di, new Map()); frames.get(di).set(zi, colors); };

  for (const { o, dev, zone, n, index } of liveOutputs()) {
    let colors;
    const measuring = rt.measure && rt.measure.id === o.id;
    const count = measuring ? rt.measure.max : n;
    if (measuring) colors = Array.from({ length: count }, (_, i) => i < rt.measure.n ? (i === rt.measure.n - 1 ? [255, 0, 0] : [255, 255, 255]) : [0, 0, 0]);
    else if (count < 1) colors = [];
    else if (rt.alertActive) colors = Array(count).fill(Math.floor(now / 300) % 2 ? [255, 0, 0] : [40, 0, 0]);
    else if (rt.flash.id === o.id && now < rt.flash.until) colors = Array(count).fill(Math.floor(now / 180) % 2 ? [255, 255, 255] : [0, 0, 0]);
    else colors = engine.renderOutput(count, virtualT, now, { s: engine.settingsFor(state, o), out: { ...o, index }, rt, speedFactor: speedFactor() });
    preview.push({ id: o.id, name: o.name, kind: o.kind, rings: o.rings, colors });
    if (dev && zone) put(dev.index, o.zone, zone.leds ? Array.from({ length: zone.leds }, (_, i) => colors[i] || [0, 0, 0]) : colors);
  }

  // "Identificar": every resizable zone of every device in its own solid color
  if (now < rt.identifyUntil) {
    for (const { device, zone, rgb } of rt.identifyLegend) { const d = devices.devices[device], z = d && d.zones[zone]; if (z && z.leds) put(device, zone, Array(z.leds).fill(rgb)); }
  }
  lastPreview = preview;
  sendsThisSecond += devices.send(frames, now, KEEPALIVE_MS);
}

// ======================= HTTP =======================
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json' };
const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((res, rej) => { let b = ''; req.on('data', d => { b += d; if (b.length > 1e6) req.destroy(); }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(e); } }); });
function serveFile(res, base, rel) {
  const f = path.normalize(path.join(base, rel));
  if (!f.startsWith(base + path.sep) && f !== base) return send(res, 403, { error: 'forbidden' });
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, { error: 'not found' });
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(f));
}
const devicesView = () => devices.devices.map(d => ({
  index: d.index, key: d.key, name: d.name, vendor: d.vendor, type: d.typeName, location: d.location,
  zones: d.zones.map(z => ({ ...z, output: (state.outputs.find(o => o.deviceKey === d.key && o.zone === z.index) || {}).id || null })),
}));

const api = {
  'GET /api/state': () => state,
  'POST /api/state': async (b) => { const { outputs, ...rest } = b; applyPatch(rest); return state; },
  'GET /api/status': () => ({
    connected: devices.connected, error: devices.lastError, openrgb: devices.openrgb, readOnly: devices.readOnly, sendRate,
    sensors: { gpuTemp: sensors.gpuTemp, gpuUtil: sensors.gpuUtil, cpu: sensors.cpu, gpuAvailable: sensors.gpuAvailable },
    features: { music: helpers.SUPPORTED, screen: helpers.SUPPORTED, gpu: sensors.gpuAvailable !== false },
    alertActive: rt.alertActive, pomodoro: pomoView(), measure: rt.measure,
    install: rt.install, canInstall: process.platform === 'win32', setupDone: state.setupDone,
    counts: { devices: devices.devices.length, outputs: state.outputs.filter(o => o.enabled).length },
    dataDir: config.DIR,
  }),
  'GET /api/devices': () => devicesView(),
  'POST /api/rescan': async () => { if (devices.connected) { await devices.scan(); await devices.prepare(state.outputs); } else await devices.connect(state.openrgb); return devicesView(); },
  'GET /api/frame': () => ({ outputs: lastPreview }),

  // ---- outputs ----
  'POST /api/outputs': async (b) => {
    const outs = [...state.outputs];
    let i = b.id ? outs.findIndex(o => o.id === b.id) : outs.findIndex(o => o.deviceKey === b.deviceKey && o.zone === b.zone);
    if (i < 0) {
      const dev = devices.byKey(b.deviceKey), zone = dev && dev.zones[b.zone];
      if (!zone) throw Object.assign(new Error('Zona no encontrada'), { code: 400 });
      outs.push(config.normalizeOutput({ name: b.name || `${dev.name} · ${zone.name}`, deviceKey: dev.key, deviceName: dev.name, zone: zone.index, zoneName: zone.name,
        leds: zone.resizable ? (b.leds || 0) : zone.leds, kind: b.kind || (dev.type === 4 ? 'strip' : zone.resizable ? 'fan' : 'other') }, outs.length));
      i = outs.length - 1;
    }
    const { id, deviceKey, zone, deviceName, zoneName, ...edit } = b;
    outs[i] = config.normalizeOutput({ ...outs[i], ...edit, own: { ...outs[i].own, ...(edit.own || {}) } }, i);
    applyPatch({ outputs: outs });
    await devices.prepare(state.outputs);
    return state.outputs[i];
  },
  'DELETE /api/outputs': async (b, url) => { applyPatch({ outputs: state.outputs.filter(o => o.id !== url.searchParams.get('id')) }); return state.outputs; },
  'POST /api/outputs/order': async (b) => {
    const byId = new Map(state.outputs.map(o => [o.id, o]));
    applyPatch({ outputs: b.ids.map(id => byId.get(id)).filter(Boolean).concat(state.outputs.filter(o => !b.ids.includes(o.id))) });
    return state.outputs;
  },
  'POST /api/flash': async (b) => { rt.flash = { id: b.id, until: Date.now() + Math.min(10, b.seconds || 3) * 1000 }; return rt.flash; },
  'POST /api/identify': async (b) => {
    const seconds = b.seconds ?? 25;
    if (seconds > 0) {
      await devices.prepareIdentify();
      let k = 0; rt.identifyLegend = [];
      for (const d of devices.devices) for (const z of d.zones) if (z.resizable) {
        const c = k++ % IDENTIFY_COLORS.length;
        rt.identifyLegend.push({ device: d.index, deviceName: d.name, zone: z.index, zoneName: z.name, rgb: IDENTIFY_COLORS[c], color: IDENTIFY_NAMES[c] });
      }
    }
    rt.identifyUntil = seconds > 0 ? Date.now() + Math.min(120, seconds) * 1000 : 0;
    if (seconds <= 0) await devices.prepare(state.outputs);
    return { until: rt.identifyUntil, legend: rt.identifyLegend.map(({ rgb, ...l }) => l) };
  },
  // ---- LED count measuring (a zone can't report how many LEDs are physically attached) ----
  'POST /api/measure': async (b) => {
    const o = state.outputs.find(x => x.id === b.id);
    if (b.action === 'start') {
      if (!o) throw Object.assign(new Error('Salida no encontrada'), { code: 400 });
      const dev = devices.byKey(o.deviceKey), zone = dev && dev.zones[o.zone];
      const max = zone ? Math.min(zone.max, 150) : 150;
      rt.measure = { id: o.id, n: Math.max(1, Math.min(max, b.n || o.leds || 8)), max };
      await devices.prepare(state.outputs, { [o.id]: max });
    } else if (b.action === 'set' && rt.measure) rt.measure.n = Math.max(1, Math.min(rt.measure.max, b.n | 0));
    else if (b.action === 'finish' && rt.measure) {
      const n = b.n ? Math.max(1, b.n | 0) : rt.measure.n, id = rt.measure.id;
      rt.measure = null;
      applyPatch({ outputs: state.outputs.map(x => x.id === id ? { ...x, leds: n } : x) });
      await devices.prepare(state.outputs);
    } else if (b.action === 'cancel') { rt.measure = null; await devices.prepare(state.outputs); }
    return rt.measure || { done: true };
  },
  'POST /api/openrgb': async (b) => {
    applyPatch({ openrgb: { ...state.openrgb, ...b } });
    if (devices.client) devices.client.close();
    devices.client = null;
    await devices.connect(state.openrgb); await devices.prepare(state.outputs);
    return { connected: devices.connected, error: devices.lastError, openrgb: devices.openrgb };
  },
  // Installs OpenRGB with winget when the user asks for it from the welcome wizard (Windows only).
  // winget shows the Windows admin prompt (UAC) itself; the user must accept it.
  'POST /api/openrgb/install': async () => {
    if (process.platform !== 'win32') throw Object.assign(new Error('La instalación automática solo está disponible en Windows'), { code: 400 });
    if (rt.install.running) return rt.install;
    rt.install = { running: true, done: false, ok: null, log: 'Descargando e instalando OpenRGB con winget… acepta el aviso de Windows si aparece.\n' };
    const p = require('child_process').spawn('winget', ['install', '--id', 'OpenRGB.OpenRGB', '-e', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'], { windowsHide: true });
    const add = (d) => { rt.install.log = (rt.install.log + String(d).replace(/[\r\u0008]+/g, '\n')).split('\n').filter(l => l.trim() && !/^[\s\-\\|/█▒]+$/.test(l)).slice(-12).join('\n') + '\n'; };
    p.stdout.on('data', add); p.stderr.on('data', add);
    p.on('error', (e) => { rt.install = { running: false, done: true, ok: false, log: rt.install.log + 'No pude ejecutar winget: ' + e.message }; });
    p.on('exit', async (code) => {
      rt.install.running = false; rt.install.done = true; rt.install.ok = code === 0;
      if (code === 0) { await devices.connect(state.openrgb); await devices.prepare(state.outputs); }
      else add(`winget terminó con código ${code}. Si el aviso de administrador expiró o lo rechazaste, inténtalo de nuevo o instala OpenRGB manualmente desde openrgb.org.`);
    });
    return rt.install;
  },
  'POST /api/setup/done': async (b) => { applyPatch({ setupDone: b.done !== false }); return { setupDone: state.setupDone }; },
  'POST /api/pomodoro': async (b) => { pomoAction(b.action); return pomoView(); },
  // ---- presets ----
  'GET /api/presets': () => presets,
  'POST /api/presets': async (b) => {
    if (!b.name) throw Object.assign(new Error('name requerido'), { code: 400 });
    const { mode, color, brightness, speed, sequence, xmas, venezuela } = state;
    presets = presets.filter(x => x.name !== b.name).concat({ name: b.name, state: { mode, color, brightness, speed, sequence, xmas, venezuela } });
    config.savePresets(presets); return presets;
  },
  'DELETE /api/presets': async (b, url) => { presets = presets.filter(x => x.name !== url.searchParams.get('name')); config.savePresets(presets); return presets; },
  'POST /api/presets/order': async (b) => {
    const byName = new Map(presets.map(x => [x.name, x]));
    presets = b.names.map(n => byName.get(n)).filter(Boolean).concat(presets.filter(x => !b.names.includes(x.name)));
    config.savePresets(presets); return presets;
  },
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const handler = api[`${req.method} ${p}`];
    if (handler) return send(res, 200, await handler(req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req), url));
    if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
    if (p === '/' ) return serveFile(res, PUBLIC, 'index.html');
    if (p.startsWith('/vendor/gsap/')) return serveFile(res, path.join(ROOT, 'node_modules', 'gsap'), decodeURIComponent(p.slice('/vendor/gsap/'.length)));
    if (p.startsWith('/assets/')) return serveFile(res, path.join(ROOT, 'assets'), decodeURIComponent(p.slice('/assets/'.length)));
    return serveFile(res, PUBLIC, decodeURIComponent(p.slice(1)));
  } catch (e) { send(res, e.code === 400 ? 400 : 500, { error: e.message }); }
});

// ======================= start =======================
startSensors();
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso (¿ya hay otra RGB Dashboard abierta?)` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', async () => {
  console.log(`RGB Dashboard en http://localhost:${PORT}  (datos: ${config.DIR})${devices.readOnly ? '  [solo lectura]' : ''}`);
  helpers.syncHelpers(state.mode, rt);
  await devices.connect(state.openrgb);
  await devices.prepare(state.outputs);
  tick();
  setInterval(() => devices.watchdog(state.openrgb, state.outputs), 5000).unref();
  setInterval(scheduleTick, 10000).unref();
});
process.on('exit', helpers.stopAll);
['SIGINT', 'SIGTERM'].forEach(sig => process.on(sig, () => process.exit()));

module.exports = { server };
