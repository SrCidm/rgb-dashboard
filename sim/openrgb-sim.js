// Fake OpenRGB SDK server (protocol v3) for development and tests — no RGB hardware needed.
// Usage: node sim/openrgb-sim.js [--port 6743]
const net = require('net');
const { PKT } = require('../src/openrgb');

const PROTOCOL = 3;

function makeDevices() {
  const mode = (name, value, colorMode = 0) => ({ name, value, flags: 0, speedMin: 0, speedMax: 0, brightnessMin: 0, brightnessMax: 0, colorsMin: 0, colorsMax: 0, speed: 0, brightness: 0, direction: 0, colorMode, colors: [] });
  const zone = (name, min, max, count) => ({ name, type: 1, min, max, count });
  return [
    { type: 0, name: 'ASUS PRIME Z790-P (simulada)', vendor: 'ASUS', description: 'Simulated AURA USB', version: '1.0', serial: 'SIM-MB-1', location: 'HID: sim-mb',
      modes: [mode('Direct', 0xFF, 1), mode('Static', 1, 2), mode('Rainbow', 5)], activeMode: 2,
      zones: [zone('Aura Mainboard', 2, 2, 2), zone('Addressable RGB Header 1', 0, 500, 0), zone('Addressable RGB Header 2', 0, 500, 0), zone('Addressable RGB Header 3', 0, 500, 0)] },
    { type: 1, name: 'Kingston Fury DDR5 RGB (simulada)', vendor: 'Kingston', description: 'Simulated DRAM', version: '1.0', serial: 'SIM-RAM-1', location: 'I2C: sim-ram-0x60',
      modes: [mode('Direct', 0, 1), mode('Rainbow Wave', 1)], activeMode: 1, zones: [zone('DRAM', 12, 12, 12)] },
    { type: 1, name: 'Kingston Fury DDR5 RGB (simulada)', vendor: 'Kingston', description: 'Simulated DRAM', version: '1.0', serial: 'SIM-RAM-2', location: 'I2C: sim-ram-0x61',
      modes: [mode('Direct', 0, 1), mode('Rainbow Wave', 1)], activeMode: 1, zones: [zone('DRAM', 12, 12, 12)] },
    { type: 2, name: 'NVIDIA GeForce RTX 4070 (simulada)', vendor: 'NVIDIA', description: 'Simulated GPU', version: '1.0', serial: 'SIM-GPU', location: 'I2C: sim-gpu',
      modes: [mode('Direct', 0, 1), mode('Static', 1, 2)], activeMode: 1, zones: [zone('Logo', 1, 1, 1)] },
  ].map(d => ({ ...d, colors: d.zones.map(z => Array(z.count).fill([0, 0, 0])) }));
}

// ---------- serialization (mirror of parseController in src/openrgb.js) ----------
function serialize(d, proto) {
  const parts = [];
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); parts.push(b); };
  const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n | 0); parts.push(b); };
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); parts.push(b); };
  const str = (s) => { const b = Buffer.from(s + '\0'); u16(b.length); parts.push(b); };
  const col = (c) => parts.push(Buffer.from([c[0], c[1], c[2], 0]));
  i32(d.type); str(d.name); if (proto >= 1) str(d.vendor); str(d.description); str(d.version); str(d.serial); str(d.location);
  u16(d.modes.length); i32(d.activeMode);
  for (const m of d.modes) {
    str(m.name); i32(m.value); u32(m.flags); u32(m.speedMin); u32(m.speedMax);
    if (proto >= 3) { u32(m.brightnessMin); u32(m.brightnessMax); }
    u32(m.colorsMin); u32(m.colorsMax); u32(m.speed); if (proto >= 3) u32(m.brightness);
    u32(m.direction); u32(m.colorMode); u16(m.colors.length); m.colors.forEach(col);
  }
  u16(d.zones.length);
  for (const z of d.zones) { str(z.name); i32(z.type); u32(z.min); u32(z.max); u32(z.count); u16(0); }
  const leds = d.zones.flatMap((z, zi) => Array.from({ length: z.count }, (_, k) => `${z.name} LED ${k + 1}`));
  u16(leds.length); leds.forEach((n, k) => { str(n); u32(k); });
  const colors = d.colors.flat();
  u16(colors.length); colors.forEach(col);
  const body = Buffer.concat(parts), size = Buffer.alloc(4); size.writeUInt32LE(body.length + 4);
  return Buffer.concat([size, body]);
}

function packet(dev, id, data = Buffer.alloc(0)) {
  const h = Buffer.alloc(16); h.write('ORGB', 0, 'ascii'); h.writeUInt32LE(dev, 4); h.writeUInt32LE(id, 8); h.writeUInt32LE(data.length, 12);
  return Buffer.concat([h, data]);
}

function readColors(data, off, n) { const out = []; for (let k = 0; k < n; k++) out.push([data[off + k * 4], data[off + k * 4 + 1], data[off + k * 4 + 2]]); return out; }

/** Start the simulator. Returns { server, devices, stats, close }. */
function start(port = 6743, host = '127.0.0.1') {
  const devices = makeDevices();
  const stats = { updates: 0, resizes: 0, customModes: 0, clients: 0 };
  const server = net.createServer(sock => {
    stats.clients++;
    let buf = Buffer.alloc(0), proto = PROTOCOL;
    sock.on('error', () => {});
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 16) {
        if (buf.toString('ascii', 0, 4) !== 'ORGB') { sock.destroy(); return; }
        const size = buf.readUInt32LE(12); if (buf.length < 16 + size) return;
        const dev = buf.readUInt32LE(4), id = buf.readUInt32LE(8), data = buf.subarray(16, 16 + size);
        buf = buf.subarray(16 + size);
        const d = devices[dev];
        switch (id) {
          case PKT.REQUEST_PROTOCOL_VERSION: { proto = Math.min(PROTOCOL, data.length >= 4 ? data.readUInt32LE(0) : 0); const b = Buffer.alloc(4); b.writeUInt32LE(PROTOCOL); sock.write(packet(0, id, b)); break; }
          case PKT.SET_CLIENT_NAME: break;
          case PKT.REQUEST_CONTROLLER_COUNT: { const b = Buffer.alloc(4); b.writeUInt32LE(devices.length); sock.write(packet(0, id, b)); break; }
          case PKT.REQUEST_CONTROLLER_DATA: if (d) sock.write(packet(dev, id, serialize(d, proto))); break;
          case PKT.RESIZEZONE: if (d) {
            const zi = data.readInt32LE(0), n = data.readInt32LE(4), z = d.zones[zi];
            if (z && n >= z.min && n <= z.max) { z.count = n; d.colors[zi] = Array(n).fill([0, 0, 0]); stats.resizes++; }
          } break;
          case PKT.UPDATEZONELEDS: if (d) {
            const zi = data.readUInt32LE(4), n = data.readUInt16LE(8);
            if (d.zones[zi]) { d.colors[zi] = readColors(data, 10, Math.min(n, d.zones[zi].count)); stats.updates++; }
          } break;
          case PKT.UPDATELEDS: if (d) {
            const n = data.readUInt16LE(4), all = readColors(data, 6, n); let k = 0;
            d.zones.forEach((z, zi) => { d.colors[zi] = all.slice(k, k + z.count); k += z.count; }); stats.updates++;
          } break;
          case PKT.SETCUSTOMMODE: if (d) { const i = d.modes.findIndex(m => /direct|custom/i.test(m.name)); if (i >= 0) d.activeMode = i; stats.customModes++; } break;
          default: break;
        }
      }
    });
  });
  server.listen(port, host);
  return { server, devices, stats, close: () => new Promise(r => server.close(r)) };
}

if (require.main === module) {
  const i = process.argv.indexOf('--port');
  const port = i > 0 ? +process.argv[i + 1] : 6743;
  const sim = start(port);
  sim.server.on('listening', () => console.log(`Simulador de OpenRGB en 127.0.0.1:${port} (${sim.devices.length} dispositivos falsos)`));
  setInterval(() => {
    const active = sim.devices.map(d => `${d.name.split(' (')[0]}: ${d.modes[d.activeMode].name}, zonas ${d.zones.map(z => z.count).join('/')}`).join(' | ');
    process.stdout.write(`\r${sim.stats.updates} actualizaciones · ${active}`.slice(0, 200));
  }, 2000);
}

module.exports = { start };
