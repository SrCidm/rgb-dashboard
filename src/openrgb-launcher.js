// Finds and starts the OpenRGB SDK server if it isn't already running.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const portOpen = (host, port) => new Promise(res => {
  const s = net.createConnection({ host, port }, () => { s.destroy(); res(true); });
  s.on('error', () => res(false));
  s.setTimeout(1500, () => { s.destroy(); res(false); });
});

/** Candidate OpenRGB executables, most specific first. */
function candidates(configured) {
  const list = [];
  if (configured) list.push(configured);
  if (process.env.OPENRGB_PATH) list.push(process.env.OPENRGB_PATH);
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    list.push(
      path.join(pf, 'OpenRGB', 'OpenRGB.exe'),
      path.join(pf86, 'OpenRGB', 'OpenRGB.exe'),
      path.join(local, 'Programs', 'OpenRGB', 'OpenRGB.exe'),
      path.join(os.homedir(), 'OpenRGB', 'OpenRGB Windows 64-bit', 'OpenRGB.exe'),
      path.join(os.homedir(), 'OpenRGB', 'OpenRGB.exe'),
    );
    // winget "portable" installs
    const wingetPkgs = path.join(local, 'Microsoft', 'WinGet', 'Packages');
    try { for (const d of fs.readdirSync(wingetPkgs)) if (/openrgb/i.test(d)) list.push(path.join(wingetPkgs, d, 'OpenRGB Windows 64-bit', 'OpenRGB.exe'), path.join(wingetPkgs, d, 'OpenRGB.exe')); } catch {}
  } else {
    list.push('/usr/bin/openrgb', '/usr/local/bin/openrgb', '/app/bin/openrgb');
  }
  // anything on PATH
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const found = execFileSync(cmd, [process.platform === 'win32' ? 'OpenRGB.exe' : 'openrgb'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/).filter(Boolean);
    list.push(...found);
  } catch {}
  return [...new Set(list)];
}

function findOpenRGB(configured) { return candidates(configured).find(p => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null; }

/**
 * Makes sure an OpenRGB SDK server answers on host:port.
 * @returns {Promise<{ running: boolean, started: boolean, exe: string|null, reason?: string }>}
 */
async function ensureOpenRGB({ host = '127.0.0.1', port = 6742, autostart = true, path: configured = '' } = {}) {
  if (await portOpen(host, port)) return { running: true, started: false, exe: null };
  const local = host === '127.0.0.1' || host === 'localhost';
  if (!autostart || !local) return { running: false, started: false, exe: null, reason: 'not-running' };
  const exe = findOpenRGB(configured);
  if (!exe) return { running: false, started: false, exe: null, reason: 'not-installed' };
  spawn(exe, ['--server', '--server-port', String(port), '--noautoconnect'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: path.dirname(exe) }).unref();
  for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 500)); if (await portOpen(host, port)) return { running: true, started: true, exe }; }
  return { running: false, started: true, exe, reason: 'no-response' };
}

module.exports = { ensureOpenRGB, findOpenRGB, portOpen };
