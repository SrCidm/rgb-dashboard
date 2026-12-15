// Effects engine: turns the current settings into LED colors for one output.
// An "output" is anything the user lit up: a fan ring, a chain of fans, an LED strip, RAM, a GPU logo...
// Nothing here knows about specific hardware.

// ---------- color math ----------
const hexToRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lerp = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t);
const scale = (c, k) => c.map(v => v * k);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (t) => t * t * (3 - 2 * t);
const hsv = (h, s = 1, v = 1) => {
  h = ((h % 360) + 360) % 360; const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
};
function gradient(stops, f) {
  f = clamp01(f) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  return lerp(hexToRgb(stops[i]), hexToRgb(stops[i + 1]), f - i);
}
const TEMP_STOPS = ['#0040ff', '#00d0ff', '#00ff60', '#ffd000', '#ff2000'];

function sequenceColorAt(seq, tMs) {
  if (!seq || !seq.length) return [0, 0, 0];
  if (seq.length === 1) return hexToRgb(seq[0].color);
  const total = seq.reduce((s, x) => s + (+x.hold || 0) + (+x.fade || 0), 0) || 1;
  let t = tMs % total;
  for (let i = 0; i < seq.length; i++) {
    const hold = +seq[i].hold || 0, fade = +seq[i].fade || 0;
    if (t < hold) return hexToRgb(seq[i].color);
    t -= hold;
    if (t < fade) return lerp(hexToRgb(seq[i].color), hexToRgb(seq[(i + 1) % seq.length].color), smooth(t / fade));
    t -= fade;
  }
  return hexToRgb(seq[0].color);
}

// Per-LED persistent buffers for stateful effects (fire, stars...), one set per output
const buffers = new Map();
function buf(name, key, n, init) {
  const k = name + ':' + key; let b = buffers.get(k);
  if (!b || b.length !== n) { b = Array(n).fill(init); buffers.set(k, b); }
  return b;
}

// Effects an individual output may use as its own effect ("efecto propio")
const OWN_MODES = ['static', 'breathing', 'rainbow', 'wave', 'comet', 'heartbeat', 'fire', 'stars', 'sequence', 'christmas', 'venezuela', 'vinotinto', 'temperature', 'off'];
const ALL_MODES = [...OWN_MODES, 'perfan', 'music', 'screen', 'pomodoro'];

/**
 * Colors for one output, before brightness.
 * @param {number} n        LEDs in the output
 * @param {number} t        speed-scaled time (ms)
 * @param {number} now      wall clock (ms)
 * @param {object} ctx      { s: settings, out: { index, rings, color, flag, id }, rt: runtime (sensors, audio, pomo, screen) }
 */
function renderEffect(n, t, now, ctx) {
  const { s, out = {}, rt = {} } = ctx;
  const rings = Math.max(1, out.rings | 0 || 1);                  // fans daisy-chained in this output
  const lpf = Math.max(1, Math.ceil(n / rings));
  const key = out.id || 'x';
  const ringOf = (i) => (out.index || 0) + Math.floor(i / lpf), posOf = (i) => (i % lpf) / lpf;
  const fill = (c) => Array(n).fill(c);
  const base = hexToRgb(s.color);
  const map = (fn) => Array.from({ length: n }, (_, i) => fn(i));
  switch (s.mode) {
    case 'off': return fill([0, 0, 0]);
    case 'static': return fill(base);
    case 'breathing': return fill(scale(base, 0.04 + 0.96 * (1 - Math.cos((t / 4000) * 2 * Math.PI)) / 2));
    case 'rainbow': return map(i => hsv(t / 20 + posOf(i) * 360));
    case 'wave': {
      const cols = (s.sequence && s.sequence.length ? s.sequence : [{ color: s.color }]).map(x => hexToRgb(x.color));
      return map(i => {
        const p = ((posOf(i) + t / 2500) % 1) * cols.length, a = Math.floor(p);
        return lerp(cols[a % cols.length], cols[(a + 1) % cols.length], smooth(p - a));
      });
    }
    case 'comet': return map(i => {
      const head = ((t / 1500 + ringOf(i) * 0.5) % 1) * lpf;
      const d = (head - (i % lpf) + lpf) % lpf, tail = lpf * 0.55;
      return scale(base, d < tail ? Math.pow(1 - d / tail, 2.2) : 0);
    });
    case 'heartbeat': {
      const p = (t % 1300) / 1300;
      const k = Math.exp(-(((p - 0.05) / 0.045) ** 2)) + 0.65 * Math.exp(-(((p - 0.25) / 0.05) ** 2));
      return fill(scale(base, 0.06 + 0.94 * clamp01(k)));
    }
    case 'fire': {
      const heat = buf('heat', key, n, 0.5);
      return heat.map((h, i) => {
        const target = Math.random() < 0.12 ? 0.55 + Math.random() * 0.45 : 0.25 + Math.random() * 0.35;
        heat[i] = h + (target - h) * 0.25;
        return gradient(['#000000', '#a00000', '#ff3000', '#ff8c00', '#ffd040'], heat[i]);
      });
    }
    case 'stars': {
      const tw = buf('tw', key, n, 0), sf = ctx.speedFactor || 1;
      return tw.map((v, i) => {
        if (v < 0.02 && Math.random() < 0.015 * sf) v = 1;
        tw[i] = v * 0.93;
        return lerp(scale(base, 0.12), [255, 255, 255], v);
      });
    }
    case 'christmas': {
      const tw = buf('tw', key, n, 0);
      const tree = s.xmas && s.xmas.style === 'tree';
      const BULBS = [[255, 20, 20], [0, 200, 60], [255, 170, 0], [30, 100, 255], [255, 70, 200]];
      const sweepP = (t % 9000) / 1400;
      return map(i => {
        const j = i % lpf; let c;
        if (tree) c = scale(BULBS[j % BULBS.length], 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t / 650 + i * 2.399)));
        else {
          const pos = j + t / 320, seg = Math.floor(pos / 3) % 2, edge = pos % 3;
          const red = [255, 0, 10], green = [0, 210, 40];
          c = seg ? red : green;
          if (edge > 2.6) c = lerp(c, seg ? green : red, (edge - 2.6) / 0.4);
          if (sweepP < 1) { const d = Math.abs(j - sweepP * lpf); c = lerp(c, [255, 255, 255], Math.exp(-(d * d) / 3)); }
        }
        let v = tw[i];
        if (v < 0.02 && Math.random() < 0.012) v = 1;
        tw[i] = v * 0.9;
        return lerp(c, [255, 200, 120], v);
      });
    }
    case 'venezuela': {
      // Each output shows one flag color (chosen per output); the blue one twinkles with white stars.
      // Every N seconds everything fades to white. Defaults are LED-calibrated: LEDs' green die is much
      // brighter than red, so a "true" yellow needs far less green, and red must carry no blue.
      const vz = s.venezuela || {};
      const C = { yellow: hexToRgb(vz.yellow || '#ff7800'), blue: hexToRgb(vz.blue || '#0030ff'), red: hexToRgb(vz.red || '#ff0000') };
      let flag = out.flag || ['yellow', 'blue', 'red'][(out.index || 0) % 3];
      if (vz.swapYR) flag = flag === 'yellow' ? 'red' : flag === 'red' ? 'yellow' : flag;
      const every = Math.max(2, +vz.whiteEvery || 10) * 1000, hold = 1600, cyc = now % every;
      const white = cyc < hold ? Math.sin(Math.PI * cyc / hold) : 0;
      const tw = buf('vzla', key, n, 0), col = C[flag] || C.yellow;
      return map(i => {
        let c = scale(col, 0.85 + 0.15 * Math.sin(t / 400 + posOf(i) * Math.PI * 2));
        if (flag === 'blue') {
          let v = tw[i];
          if (v < 0.02 && Math.random() < 0.02) v = 1;
          tw[i] = v * 0.88;
          c = lerp(c, [255, 255, 255], v * 0.9);
        }
        return lerp(c, [255, 255, 255], white);
      });
    }
    case 'vinotinto': {
      const WINE = [150, 0, 42], GOLD = [255, 140, 0];
      const cyc = t % 12000;
      if (cyc > 10000) {
        const g = cyc - 10000, flash = Math.floor(g / 120) % 2;
        return map(i => scale([WINE, GOLD, [255, 255, 255]][Math.floor(((posOf(i) + g / 600) % 1) * 6) % 3], flash ? 1 : 0.55));
      }
      return map(i => {
        const sheen = 0.5 + 0.5 * Math.sin((posOf(i) - t / 3000) * Math.PI * 2);
        let c = scale(WINE, 0.55 + 0.45 * sheen);
        if (sheen > 0.93) c = lerp(c, GOLD, (sheen - 0.93) / 0.07 * 0.85);
        return c;
      });
    }
    case 'perfan': return fill(hexToRgb(out.color || s.color));
    case 'temperature': {
      const sens = rt.sensors || {};
      const v = s.temp.source === 'cpu' || sens.gpuTemp == null ? sens.cpu : sens.gpuTemp;
      if (v == null) return fill([40, 40, 40]);
      const f = clamp01((v - s.temp.min) / Math.max(1, s.temp.max - s.temp.min));
      return fill(scale(gradient(TEMP_STOPS, f), 0.82 + 0.18 * Math.sin(now / 1000 * Math.PI * (0.5 + 2.5 * f))));
    }
    case 'music': {
      const cols = (s.sequence && s.sequence.length ? s.sequence : [{ color: s.color }]).map(x => hexToRgb(x.color));
      const a = rt.audio || { env: 0, beat: 0 }, c = cols[a.beat % cols.length];
      return map(i => scale(c, posOf(i) <= a.env + 0.02 ? 0.15 + 0.85 * a.env : 0.06));
    }
    case 'screen': return fill((rt.screen && rt.screen.cur) || [0, 0, 0]);
    case 'pomodoro': {
      const p = rt.pomo || {}, total = (p.phase === 'rest' ? s.pomodoro.rest : s.pomodoro.work) * 60000;
      const remaining = p.running ? Math.max(0, p.endsAt - now) : (p.remaining ?? total);
      if (now < (p.flashUntil || 0)) return fill(Math.floor(now / 250) % 2 ? [255, 255, 255] : [0, 0, 0]);
      const c = hexToRgb(p.phase === 'rest' ? '#20ff70' : '#ff2a2a'), f = remaining / total;
      const k = p.running ? 1 : 0.35 + 0.65 * (1 - Math.cos(now / 1500 * Math.PI)) / 2;
      return map(i => scale(c, (posOf(i) < f ? 1 : 0.07) * k));
    }
    case 'sequence': default: return fill(sequenceColorAt(s.sequence, t));
  }
}

/** Settings an output actually uses: global ones, or its own effect when "efecto propio" is on. */
function settingsFor(state, out) {
  const own = out && out.own;
  if (!own || !own.enabled || !OWN_MODES.includes(own.mode)) return state;
  return { ...state, mode: own.mode, color: own.color || state.color, brightness: own.brightness ?? state.brightness };
}

/** Final 0-255 integer colors for an output, brightness applied. */
function renderOutput(n, t, now, ctx) {
  const b = clamp01((ctx.s.brightness ?? 100) / 100);
  return renderEffect(n, t, now, ctx).map(c => c.map(v => Math.round(Math.max(0, Math.min(255, v * b)))));
}

module.exports = { renderEffect, renderOutput, settingsFor, OWN_MODES, ALL_MODES, hexToRgb, lerp, clamp01, hsv };
