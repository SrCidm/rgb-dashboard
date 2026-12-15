// Windows-only helper processes: system audio level (Música) and dominant screen color (Pantalla).
const path = require('path');
const { spawn } = require('child_process');

const SUPPORTED = process.platform === 'win32';
const running = {};

function run(name, onLine) {
  if (!SUPPORTED || running[name]) return;
  const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'helpers', name + '.ps1')], { windowsHide: true });
  let buf = '';
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
  p.stderr.on('data', d => console.error(`[${name}]`, String(d).trim()));
  p.on('exit', () => { if (running[name] === p) delete running[name]; });
  running[name] = p;
}
function stop(name) { const p = running[name]; if (p) { delete running[name]; p.kill(); } }
function stopAll() { Object.keys(running).forEach(stop); }

/** Start/stop helpers to match the active effect. rt.audio.peak and rt.screen.target are updated live. */
function syncHelpers(mode, rt) {
  if (mode === 'music') run('audio-meter', (l) => { const v = parseFloat(l); if (!isNaN(v)) rt.audio.peak = v; });
  else stop('audio-meter');
  if (mode === 'screen') run('screen-color', (l) => { const v = l.split(',').map(Number); if (v.length === 3 && v.every(x => !isNaN(x))) rt.screen.target = v; });
  else stop('screen-color');
}

module.exports = { syncHelpers, stopAll, SUPPORTED };
