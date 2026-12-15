// User configuration: global effect settings, the user's outputs (named LED zones), presets.
// Stored per user, outside the program folder, so updates never overwrite anyone's setup.
const fs = require('fs');
const os = require('os');
const path = require('path');

function dataDir() {
  const argIdx = process.argv.indexOf('--data');
  if (argIdx > 0 && process.argv[argIdx + 1]) return path.resolve(process.argv[argIdx + 1]);
  if (process.env.RGB_DASHBOARD_DATA) return path.resolve(process.env.RGB_DASHBOARD_DATA);
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'RGB Dashboard');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'RGB Dashboard');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'rgb-dashboard');
}

const DIR = dataDir();
const STATE_FILE = path.join(DIR, 'state.json');
const PRESETS_FILE = path.join(DIR, 'presets.json');

const DEFAULT_STATE = {
  setupDone: false,
  mode: 'rainbow',
  color: '#00ff66',
  brightness: 100,
  speed: 5,
  fps: 30,
  sequence: [
    { color: '#ff0040', hold: 1500, fade: 800 },
    { color: '#7a00ff', hold: 1500, fade: 800 },
    { color: '#00c8ff', hold: 1500, fade: 800 },
  ],
  temp: { source: 'gpu', min: 40, max: 80 },
  alert: { enabled: true, threshold: 80 },
  music: { sensitivity: 6 },
  pomodoro: { work: 25, rest: 5 },
  xmas: { style: 'classic' },
  venezuela: { whiteEvery: 10, swapYR: false, yellow: '#ff7800', blue: '#0030ff', red: '#ff0000' },
  schedule: [],
  lastOnMode: 'rainbow',
  // Outputs: [{ id, name, deviceKey, deviceName, zone, zoneName, leds, kind, rings, enabled, color, flag, own }]
  outputs: [],
  openrgb: { host: '127.0.0.1', port: 6742, autostart: true, path: '' },
};

const OUTPUT_DEFAULTS = { kind: 'fan', rings: 1, enabled: true, color: '#7a00ff', flag: '', own: { enabled: false, mode: 'static', color: '#ffffff', brightness: 100 } };

function normalizeOutput(o, i) {
  const out = { ...OUTPUT_DEFAULTS, ...o };
  out.own = { ...OUTPUT_DEFAULTS.own, ...(o.own || {}) };
  out.id = out.id || 'o' + Date.now().toString(36) + i;
  out.leds = Math.max(0, out.leds | 0);
  out.rings = Math.max(1, out.rings | 0 || 1);
  return out;
}

function withDefaults(s = {}) {
  const out = { ...DEFAULT_STATE, ...s };
  for (const k of ['temp', 'alert', 'music', 'pomodoro', 'xmas', 'venezuela', 'openrgb']) out[k] = { ...DEFAULT_STATE[k], ...(s[k] || {}) };
  out.outputs = (Array.isArray(s.outputs) ? s.outputs : []).map(normalizeOutput);
  return out;
}

const DEFAULT_PRESETS = [
  { name: 'Arcoíris', state: { mode: 'rainbow' } },
  { name: 'Cyberpunk', state: { mode: 'sequence', sequence: [{ color: '#ff00aa', hold: 1200, fade: 600 }, { color: '#00e5ff', hold: 1200, fade: 600 }] } },
  { name: 'Fuego', state: { mode: 'fire' } },
  { name: 'Océano', state: { mode: 'breathing', color: '#0077ff' } },
  { name: 'Navidad', state: { mode: 'christmas', xmas: { style: 'classic' } } },
  { name: 'Árbol de Navidad', state: { mode: 'christmas', xmas: { style: 'tree' } } },
  { name: 'Venezuela', state: { mode: 'venezuela' } },
  { name: 'Vinotinto', state: { mode: 'vinotinto' } },
];

const readJson = (f, fb) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fb; } };
function ensureDir() { fs.mkdirSync(DIR, { recursive: true }); }

function load() {
  return { state: withDefaults(readJson(STATE_FILE, {})), presets: readJson(PRESETS_FILE, DEFAULT_PRESETS) };
}
let saveTimer = null;
function saveState(state) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { ensureDir(); fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); }, 300);
}
function savePresets(presets) { ensureDir(); fs.writeFileSync(PRESETS_FILE, JSON.stringify(presets, null, 2)); }

module.exports = { DIR, load, saveState, savePresets, withDefaults, normalizeOutput, DEFAULT_PRESETS };
