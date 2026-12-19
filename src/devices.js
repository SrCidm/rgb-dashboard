// Device manager: talks to OpenRGB, discovers every RGB device on the PC and sends colors to the
// zones the user mapped to outputs. Only devices that have at least one enabled output are switched
// to "Direct" mode, so anything the user didn't pick keeps doing its own thing.
const { OpenRGB } = require('./openrgb');
const { ensureOpenRGB } = require('./openrgb-launcher');

const DEVICE_TYPES = ['Placa madre', 'Memoria RAM', 'Tarjeta gráfica', 'Refrigeración', 'Tira LED', 'Teclado', 'Mouse', 'Mousepad',
  'Audífonos', 'Soporte de audífonos', 'Control', 'Luz', 'Parlante', 'Virtual', 'Almacenamiento', 'Gabinete', 'Micrófono', 'Accesorio', 'Teclado numérico', 'Otro'];

/** Stable identity for a device across restarts (indexes can change when hardware is added). */
const deviceKey = (d) => [d.name, d.location || d.serial || ''].join('|');

class DeviceManager {
  constructor({ readOnly = false, log = console } = {}) {
    this.readOnly = readOnly;
    this.log = log;
    this.client = null;
    this.devices = [];            // [{ index, key, name, vendor, type, typeName, location, zones, modes, activeMode }]
    this.connecting = false;
    this.lastError = '';
    this.openrgb = { running: false, reason: '', exe: null };
    this.needsRescan = false;
    this.scanned = false;
    this.lastSent = new Map();    // deviceIndex -> key of last frame sent
    this.lastSendAt = new Map();
  }

  // "connected" only once the device list has been read, so nobody sees an empty list mid-connect
  get connected() { return !!this.client && !this.client.closed && this.scanned; }
  byKey(key) { return this.devices.find(d => d.key === key) || null; }

  async connect(cfg) {
    if (this.connecting) return; this.connecting = true;
    try {
      this.openrgb = await ensureOpenRGB(cfg);
      if (!this.openrgb.running) throw new Error({
        'not-installed': 'OpenRGB no está instalado (o no lo encuentro). Instálalo desde openrgb.org o con: winget install OpenRGB.OpenRGB',
        'not-running': 'OpenRGB no está corriendo con el servidor SDK activado.',
        'no-response': 'Inicié OpenRGB pero su servidor SDK no respondió.',
      }[this.openrgb.reason] || 'No se pudo conectar con OpenRGB.');
      this.scanned = false;
      const c = new OpenRGB(cfg.host, cfg.port);
      await c.connect('RGB Dashboard');
      c.onDeviceListUpdated = () => { this.needsRescan = true; };
      c.sock.on('close', () => { if (this.client === c) { this.client = null; this.lastError = 'Se perdió la conexión con OpenRGB'; } });
      this.client = c;
      await this.scan();
      this.lastError = '';
      this.log.log(`Conectado a OpenRGB: ${this.devices.length} dispositivo(s)`);
    } catch (e) {
      this.lastError = e.message; this.client = null;
      this.log.error('OpenRGB:', e.message);
    } finally { this.connecting = false; }
  }

  async scan() {
    const n = await this.client.count();
    const list = [];
    for (let i = 0; i < n; i++) {
      const d = await this.client.controller(i);
      list.push({
        index: i, key: deviceKey(d), name: d.name, vendor: d.vendor, type: d.type, typeName: DEVICE_TYPES[d.type] || 'Otro',
        location: d.location, serial: d.serial, modes: d.modes.map(m => m.name), activeMode: d.activeMode,
        zones: d.zones.map((z, zi) => ({ index: zi, name: z.name, leds: z.ledsCount, min: z.ledsMin, max: z.ledsMax, resizable: z.ledsMax > z.ledsMin })),
      });
    }
    this.devices = list;
    this.needsRescan = false;
    this.scanned = true;
    this.lastSent.clear();
    return list;
  }

  async refreshDevice(i) {
    const d = await this.client.controller(i);
    const dev = this.devices[i]; if (!dev) return;
    dev.activeMode = d.activeMode; dev.modes = d.modes.map(m => m.name);
    d.zones.forEach((z, zi) => { if (dev.zones[zi]) dev.zones[zi].leds = z.ledsCount; });
  }

  /** Resize resizable zones to the outputs' LED counts and put used devices in Direct mode. */
  async prepare(outputs, extra = {}) {
    if (!this.connected || this.readOnly) return;
    const used = new Set();
    for (const o of outputs) {
      if (!o.enabled) continue;
      const dev = this.byKey(o.deviceKey); if (!dev) continue;
      const zone = dev.zones[o.zone]; if (!zone) continue;
      used.add(dev.index);
      const want = extra[o.id] ?? o.leds;
      if (zone.resizable && want > 0) {
        const size = Math.max(zone.min, Math.min(zone.max, want));
        if (zone.leds !== size) { this.client.resizeZone(dev.index, o.zone, size); zone.leds = size; }
      }
    }
    for (const i of used) this.client.setCustomMode(i);
    await new Promise(r => setTimeout(r, 250));
    for (const i of used) await this.refreshDevice(i).catch(() => {});
    this.lastSent.clear();
  }

  /** Make every resizable zone visible (for the "identify" test) and switch those devices to Direct. */
  async prepareIdentify(minLeds = 24) {
    if (!this.connected || this.readOnly) return;
    const used = new Set();
    for (const dev of this.devices) for (const z of dev.zones) if (z.resizable) {
      used.add(dev.index);
      if (z.leds < 1) { const size = Math.max(z.min, Math.min(z.max, minLeds)); this.client.resizeZone(dev.index, z.index, size); z.leds = size; }
    }
    for (const i of used) this.client.setCustomMode(i);
    await new Promise(r => setTimeout(r, 250));
    for (const i of used) await this.refreshDevice(i).catch(() => {});
    this.lastSent.clear();
  }

  /** frames: Map deviceIndex -> Map zoneIndex -> colors. Sends only what changed (plus a keep-alive). */
  send(frames, now, keepAliveMs = 3000) {
    if (!this.connected || this.readOnly) return 0;
    let sent = 0;
    for (const [di, zones] of frames) {
      const key = JSON.stringify([...zones]);
      if (key === this.lastSent.get(di) && now - (this.lastSendAt.get(di) || 0) < keepAliveMs) continue;
      for (const [zi, colors] of zones) if (colors.length) this.client.updateZoneLeds(di, zi, colors);
      this.lastSent.set(di, key); this.lastSendAt.set(di, now); sent++;
    }
    return sent;
  }

  /** Periodic health check: reconnect, rescan when hardware changed, re-take Direct mode if lost. */
  async watchdog(cfg, outputs) {
    if (!this.connected) { await this.connect(cfg); if (this.connected) await this.prepare(outputs); return; }
    try {
      if (this.needsRescan) { await this.scan(); await this.prepare(outputs); return; }
      if (this.readOnly) return;
      const used = new Set(outputs.filter(o => o.enabled).map(o => this.byKey(o.deviceKey)).filter(Boolean).map(d => d.index));
      for (const i of used) {
        await this.refreshDevice(i);
        const dev = this.devices[i], mode = dev.modes[dev.activeMode] || '';
        const hasDirect = dev.modes.some(m => /direct|custom/i.test(m));
        if (hasDirect && !/direct|custom/i.test(mode)) { this.client.setCustomMode(i); this.lastSent.delete(i); this.log.log(`Recuperando modo Direct en ${dev.name}`); }
      }
    } catch (e) { this.lastError = e.message; }
  }
}

module.exports = { DeviceManager, deviceKey, DEVICE_TYPES };
