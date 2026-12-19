// Generates the README screenshots with the OpenRGB simulator and headless Chrome/Edge (no RGB hardware used).
// Usage: npm run screenshots   ->  docs/screenshots/*.png
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const sim = require('../sim/openrgb-sim');

const root = path.join(__dirname, '..');
const out = path.join(root, 'docs', 'screenshots');
const SIM = 6760, W = 1600, H = 900;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const browser = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(p => p && fs.existsSync(p));
if (!browser) { console.error('No encontré Chrome/Edge. Define CHROME_PATH.'); process.exit(1); }

function startServer(port, data) {
  const p = spawn(process.execPath, [path.join(root, 'src', 'server.js'), '--port', String(port), '--openrgb-port', String(SIM), '--data', data], { stdio: 'ignore' });
  return p;
}
async function api(port, method, p, body) {
  const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
async function ready(port) { for (let i = 0; i < 60; i++) { try { if ((await api(port, 'GET', '/api/status')).connected) return; } catch {} await wait(250); } throw new Error('server did not start'); }
function shot(url, file) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'rgbshot-'));
  execFileSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-prefers-reduced-motion', `--user-data-dir=${prof}`,
    `--window-size=${W},${H}`, '--virtual-time-budget=6000', `--screenshot=${path.join(out, file)}`, url], { stdio: 'ignore' });
  fs.rmSync(prof, { recursive: true, force: true });
  console.log('  ' + file);
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const s = sim.start(SIM);
  const dataA = fs.mkdtempSync(path.join(os.tmpdir(), 'rgbdash-shot-')), dataB = fs.mkdtempSync(path.join(os.tmpdir(), 'rgbdash-shot-'));
  const a = startServer(7801, dataA), b = startServer(7802, dataB);
  try {
    await ready(7801); await ready(7802);
    // A: a configured PC
    const devs = await api(7801, 'GET', '/api/devices');
    const mb = devs[0];
    await api(7801, 'POST', '/api/outputs', { deviceKey: mb.key, zone: 1, name: 'Ventilador trasero', kind: 'fan', leds: 24 });
    await api(7801, 'POST', '/api/outputs', { deviceKey: mb.key, zone: 2, name: 'Ventiladores frontales', kind: 'fan', rings: 3, leds: 54 });
    await api(7801, 'POST', '/api/outputs', { deviceKey: mb.key, zone: 3, name: 'Tira frontal', kind: 'strip', leds: 40 });
    for (const [i, d] of devs.slice(1).entries()) await api(7801, 'POST', '/api/outputs', { deviceKey: d.key, zone: 0, name: d.type === 'Memoria RAM' ? `RAM ${i + 1}` : 'Logo GPU' });
    await api(7801, 'POST', '/api/setup/done', { done: true });
    await api(7801, 'POST', '/api/state', { mode: 'rainbow', brightness: 100, speed: 5 });
    await wait(500);
    console.log('Capturas en docs/screenshots:');
    shot('http://localhost:7801/#effects', 'dashboard.png');
    shot('http://localhost:7801/#devices', 'devices.png');
    await api(7801, 'POST', '/api/state', { mode: 'venezuela' }); await wait(300);
    shot('http://localhost:7801/#effects', 'venezuela.png');
    // B: brand-new install -> welcome wizard
    shot('http://localhost:7802/', 'wizard.png');
  } finally {
    a.kill(); b.kill(); await s.close();
    for (const d of [dataA, dataB]) fs.rmSync(d, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
