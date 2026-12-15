// Minimal OpenRGB SDK client (protocol v3), no dependencies.
const net = require('net');

const PKT = {
  REQUEST_CONTROLLER_COUNT: 0,
  REQUEST_CONTROLLER_DATA: 1,
  REQUEST_PROTOCOL_VERSION: 40,
  SET_CLIENT_NAME: 50,
  DEVICE_LIST_UPDATED: 100,
  RESIZEZONE: 1000,
  UPDATELEDS: 1050,
  UPDATEZONELEDS: 1051,
  SETCUSTOMMODE: 1100,
  UPDATEMODE: 1101,
};
const CLIENT_PROTOCOL = 3;

class OpenRGB {
  constructor(host = '127.0.0.1', port = 6742) {
    this.host = host; this.port = port;
    this.buf = Buffer.alloc(0);
    this.waiters = [];
    this.protocol = 0;
  }

  connect(name = 'RGB Dashboard') {
    return new Promise((resolve, reject) => {
      this.sock = net.createConnection({ host: this.host, port: this.port }, async () => {
        try {
          const v = Buffer.alloc(4); v.writeUInt32LE(CLIENT_PROTOCOL);
          this.send(0, PKT.REQUEST_PROTOCOL_VERSION, v);
          const r = await this.recv(PKT.REQUEST_PROTOCOL_VERSION);
          this.protocol = Math.min(CLIENT_PROTOCOL, r.data.readUInt32LE(0));
          this.send(0, PKT.SET_CLIENT_NAME, Buffer.from(name + '\0'));
          resolve(this);
        } catch (e) { reject(e); }
      });
      this.sock.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.drain(); });
      this.sock.on('error', (e) => { reject(e); this.waiters.forEach(w => w.reject(e)); this.waiters = []; });
      this.sock.on('close', () => { this.closed = true; });
    });
  }

  close() { if (this.sock) this.sock.end(); }

  send(dev, id, data = Buffer.alloc(0)) {
    const h = Buffer.alloc(16);
    h.write('ORGB', 0, 'ascii');
    h.writeUInt32LE(dev, 4); h.writeUInt32LE(id, 8); h.writeUInt32LE(data.length, 12);
    this.sock.write(Buffer.concat([h, data]));
  }

  drain() {
    while (this.buf.length >= 16) {
      const size = this.buf.readUInt32LE(12);
      if (this.buf.length < 16 + size) return;
      const pkt = { dev: this.buf.readUInt32LE(4), id: this.buf.readUInt32LE(8), data: this.buf.subarray(16, 16 + size) };
      this.buf = this.buf.subarray(16 + size);
      if (pkt.id === PKT.DEVICE_LIST_UPDATED) { if (this.onDeviceListUpdated) this.onDeviceListUpdated(); continue; }
      const i = this.waiters.findIndex(w => w.id === pkt.id);
      if (i >= 0) { const [w] = this.waiters.splice(i, 1); clearTimeout(w.t); w.resolve(pkt); }
    }
  }

  recv(id, ms = 5000) {
    return new Promise((resolve, reject) => {
      const w = { id, resolve, reject };
      w.t = setTimeout(() => { this.waiters = this.waiters.filter(x => x !== w); reject(new Error('timeout waiting for packet ' + id)); }, ms);
      this.waiters.push(w);
    });
  }

  async count() {
    this.send(0, PKT.REQUEST_CONTROLLER_COUNT);
    return (await this.recv(PKT.REQUEST_CONTROLLER_COUNT)).data.readUInt32LE(0);
  }

  async controller(i) {
    const v = Buffer.alloc(4); v.writeUInt32LE(this.protocol);
    this.send(i, PKT.REQUEST_CONTROLLER_DATA, v);
    return parseController((await this.recv(PKT.REQUEST_CONTROLLER_DATA)).data, this.protocol, i);
  }

  async controllers() {
    const n = await this.count();
    const out = [];
    for (let i = 0; i < n; i++) out.push(await this.controller(i));
    return out;
  }

  setCustomMode(dev) { this.send(dev, PKT.SETCUSTOMMODE); }

  resizeZone(dev, zone, size) {
    const b = Buffer.alloc(8); b.writeInt32LE(zone, 0); b.writeInt32LE(size, 4);
    this.send(dev, PKT.RESIZEZONE, b);
  }

  // colors: array of [r,g,b]
  updateLeds(dev, colors) {
    const b = Buffer.alloc(4 + 2 + colors.length * 4);
    b.writeUInt32LE(b.length, 0); b.writeUInt16LE(colors.length, 4);
    colors.forEach((c, i) => { b[6 + i * 4] = c[0]; b[7 + i * 4] = c[1]; b[8 + i * 4] = c[2]; });
    this.send(dev, PKT.UPDATELEDS, b);
  }

  updateZoneLeds(dev, zone, colors) {
    const b = Buffer.alloc(4 + 4 + 2 + colors.length * 4);
    b.writeUInt32LE(b.length, 0); b.writeUInt32LE(zone, 4); b.writeUInt16LE(colors.length, 8);
    colors.forEach((c, i) => { b[10 + i * 4] = c[0]; b[11 + i * 4] = c[1]; b[12 + i * 4] = c[2]; });
    this.send(dev, PKT.UPDATEZONELEDS, b);
  }

  // mode: a mode object as returned by parseController, with fields possibly changed
  updateMode(dev, modeIndex, mode) {
    const parts = [];
    const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); parts.push(b); };
    const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n | 0); parts.push(b); };
    const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); parts.push(b); };
    const str = (s) => { const sb = Buffer.from(s + '\0'); u16(sb.length); parts.push(sb); };
    i32(modeIndex);
    str(mode.name); i32(mode.value); u32(mode.flags);
    u32(mode.speedMin); u32(mode.speedMax);
    if (this.protocol >= 3) { u32(mode.brightnessMin); u32(mode.brightnessMax); }
    u32(mode.colorsMin); u32(mode.colorsMax);
    u32(mode.speed);
    if (this.protocol >= 3) u32(mode.brightness);
    u32(mode.direction); u32(mode.colorMode);
    u16(mode.colors.length);
    mode.colors.forEach(c => parts.push(Buffer.from([c[0], c[1], c[2], 0])));
    const body = Buffer.concat(parts);
    const size = Buffer.alloc(4); size.writeUInt32LE(body.length + 4);
    this.send(dev, PKT.UPDATEMODE, Buffer.concat([size, body]));
  }
}

function parseController(d, proto, index) {
  let o = 0;
  const u32 = () => { const v = d.readUInt32LE(o); o += 4; return v; };
  const i32 = () => { const v = d.readInt32LE(o); o += 4; return v; };
  const u16 = () => { const v = d.readUInt16LE(o); o += 2; return v; };
  const str = () => { const n = u16(); const s = d.toString('utf8', o, o + n).replace(/\0+$/, ''); o += n; return s; };
  const color = () => { const c = [d[o], d[o + 1], d[o + 2]]; o += 4; return c; };

  u32(); // data size
  const c = { index, type: i32(), name: str() };
  if (proto >= 1) c.vendor = str();
  c.description = str(); c.version = str(); c.serial = str(); c.location = str();
  const nModes = u16();
  c.activeMode = i32();
  c.modes = [];
  for (let m = 0; m < nModes; m++) {
    const mode = { name: str(), value: i32(), flags: u32(), speedMin: u32(), speedMax: u32() };
    if (proto >= 3) { mode.brightnessMin = u32(); mode.brightnessMax = u32(); }
    mode.colorsMin = u32(); mode.colorsMax = u32(); mode.speed = u32();
    if (proto >= 3) mode.brightness = u32();
    mode.direction = u32(); mode.colorMode = u32();
    const nc = u16(); mode.colors = [];
    for (let k = 0; k < nc; k++) mode.colors.push(color());
    c.modes.push(mode);
  }
  const nZones = u16();
  c.zones = [];
  for (let z = 0; z < nZones; z++) {
    const zone = { name: str(), type: i32(), ledsMin: u32(), ledsMax: u32(), ledsCount: u32() };
    const matrixLen = u16();
    if (matrixLen > 0) o += matrixLen;
    c.zones.push(zone);
  }
  const nLeds = u16();
  c.leds = [];
  for (let l = 0; l < nLeds; l++) c.leds.push({ name: str(), value: u32() });
  const nColors = u16();
  c.colors = [];
  for (let k = 0; k < nColors; k++) c.colors.push(color());
  return c;
}

module.exports = { OpenRGB, PKT, parseController };
