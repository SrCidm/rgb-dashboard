const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');
const { withDefaults } = require('../src/config');

const base = withDefaults({});
const render = (patch, out = {}, n = 24) => engine.renderOutput(n, 1000, Date.now(), { s: { ...base, ...patch }, out: { id: 't', index: 0, ...out }, rt: {} });

test('static paints every LED with the chosen color at full brightness', () => {
  const c = render({ mode: 'static', color: '#ff0000', brightness: 100 });
  assert.strictEqual(c.length, 24);
  assert.ok(c.every(x => x[0] === 255 && x[1] === 0 && x[2] === 0));
});

test('brightness scales colors', () => {
  const c = render({ mode: 'static', color: '#ffffff', brightness: 50 });
  assert.ok(c.every(x => x[0] === 128));
});

test('off is black', () => {
  assert.ok(render({ mode: 'off' }).every(x => x.every(v => v === 0)));
});

test('every effect returns n valid colors', () => {
  for (const mode of engine.ALL_MODES) {
    const c = render({ mode }, {}, 17);
    assert.strictEqual(c.length, 17, mode);
    assert.ok(c.every(x => x.length === 3 && x.every(v => Number.isInteger(v) && v >= 0 && v <= 255)), mode);
  }
});

test('venezuela uses the flag color assigned to the output, and swapYR swaps yellow/red', () => {
  const now = 10_000 * 7 + 5000;                     // away from the white flash
  const r = (flag, swapYR = false) => engine.renderOutput(10, 0, now, { s: { ...base, mode: 'venezuela', venezuela: { ...base.venezuela, swapYR } }, out: { id: flag + swapYR, flag }, rt: {} });
  assert.ok(r('red').every(c => c[0] > 150 && c[1] === 0 && c[2] === 0));
  assert.ok(r('yellow', true).every(c => c[0] > 150 && c[1] === 0), 'yellow becomes red when swapped');
});

test('own effect overrides the global one for a single output', () => {
  const out = { own: { enabled: true, mode: 'static', color: '#0000ff', brightness: 100 } };
  const s = engine.settingsFor({ ...base, mode: 'rainbow' }, out);
  assert.strictEqual(s.mode, 'static');
  assert.strictEqual(engine.settingsFor({ ...base, mode: 'rainbow' }, { own: { enabled: false } }).mode, 'rainbow');
});
