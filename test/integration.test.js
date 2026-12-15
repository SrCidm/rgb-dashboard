// End-to-end: simulator (fake OpenRGB) + the real server, talking over HTTP.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const sim = require('../sim/openrgb-sim');

const SIM_PORT = 6751, PORT = 7791;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const http = async (method, p, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
async function until(fn, ms = 5000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await wait(100); } return false; }

test('dashboard drives any device the user maps, and leaves the rest alone', async (t) => {
  const s = sim.start(SIM_PORT);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'rgbdash-'));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js'), '--port', String(PORT), '--openrgb-port', String(SIM_PORT), '--data', data], { stdio: 'ignore' });
  t.after(async () => { srv.kill(); await s.close(); fs.rmSync(data, { recursive: true, force: true }); });

  assert.ok(await until(async () => { try { return (await http('GET', '/api/status')).connected; } catch { return false; } }, 10000), 'server connects to the simulator');

  // 1. every device is discovered, with resizable zones flagged
  const devices = await http('GET', '/api/devices');
  assert.strictEqual(devices.length, 4);
  const mb = devices.find(d => d.type === 'Placa madre');
  assert.ok(mb.zones.filter(z => z.resizable).length === 3);
  assert.strictEqual(devices.find(d => d.type === 'Memoria RAM').zones[0].leds, 12, 'fixed zones report their LED count');

  // 2. map ARGB header 1 as a named fan with 16 LEDs
  const out = await http('POST', '/api/outputs', { deviceKey: mb.key, zone: 1, name: 'Ventilador frontal', leds: 16 });
  assert.strictEqual(out.name, 'Ventilador frontal');
  assert.ok(await until(() => s.devices[0].zones[1].count === 16), 'zone resized to 16 LEDs');
  assert.strictEqual(s.devices[0].modes[s.devices[0].activeMode].name, 'Direct', 'motherboard switched to Direct');
  assert.notStrictEqual(s.devices[1].modes[s.devices[1].activeMode].name, 'Direct', 'unmapped RAM keeps its own effect');

  // 3. colors reach the hardware
  await http('POST', '/api/state', { mode: 'static', color: '#ff0000', brightness: 100 });
  assert.ok(await until(() => s.devices[0].colors[1].length === 16 && s.devices[0].colors[1].every(c => c[0] === 255 && c[1] === 0 && c[2] === 0)), 'header 1 is red');

  // 4. measuring LEDs: light the first N, then save
  await http('POST', '/api/measure', { id: out.id, action: 'start', n: 5 });
  assert.ok(await until(() => { const c = s.devices[0].colors[1]; return c[3] && c[3][0] === 255 && c[3][1] === 255 && c[4][1] === 0 && c[5][0] === 0; }), 'first 4 white, 5th red, rest off');
  await http('POST', '/api/measure', { id: out.id, action: 'finish', n: 18 });
  assert.ok(await until(() => s.devices[0].zones[1].count === 18), 'saved LED count applied');

  // 5. identify lights every resizable zone in its own color
  const id = await http('POST', '/api/identify', { seconds: 5 });
  assert.strictEqual(id.legend.length, 3);
  assert.ok(await until(() => (s.devices[0].colors[2][0] || [])[1] === 255), 'header 2 shows green');
  await http('POST', '/api/identify', { seconds: 0 });

  // 6. per-output own effect
  await http('POST', '/api/outputs', { id: out.id, own: { enabled: true, mode: 'static', color: '#0000ff' } });
  assert.ok(await until(() => s.devices[0].colors[1].every(c => c[2] === 255 && c[0] === 0)), 'own effect: blue');

  // 7. outputs can be reordered (order drives the preview and effects like comet/venezuela)
  const ram = devices.find(d => d.type === 'Memoria RAM');
  const out2 = await http('POST', '/api/outputs', { deviceKey: ram.key, zone: 0, name: 'RAM 1', enabled: true });
  assert.strictEqual(out2.leds, 12, 'fixed zone takes its LED count from the device');
  const ordered = await http('POST', '/api/outputs/order', { ids: [out2.id, out.id] });
  assert.deepStrictEqual(ordered.map(o => o.id), [out2.id, out.id]);

  // 8. first-run flag for the welcome wizard
  assert.strictEqual((await http('GET', '/api/status')).setupDone, false);
  await http('POST', '/api/setup/done', { done: true });
  assert.strictEqual((await http('GET', '/api/status')).setupDone, true);

  // 9. config is persisted in the data folder
  await wait(500);
  const saved = JSON.parse(fs.readFileSync(path.join(data, 'state.json'), 'utf8'));
  assert.strictEqual(saved.outputs.find(o => o.id === out.id).leds, 18);
  assert.strictEqual(saved.setupDone, true);
});
