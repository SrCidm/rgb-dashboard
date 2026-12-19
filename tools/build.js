// Builds a self-contained Windows package (no Node.js install needed by the user):
//   dist/RGB Dashboard/             app + runtime\node.exe (copy of the Node running this script)
//   dist/RGB-Dashboard-<v>-win-x64-portable.zip
// The installer (installer/rgb-dashboard.iss, Inno Setup) packages dist/RGB Dashboard/.
// Usage: node tools/build.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

if (process.platform !== 'win32') { console.error('El paquete de Windows se construye en Windows (o en GitHub Actions).'); process.exit(1); }

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const dist = path.join(root, 'dist');
const app = path.join(dist, 'RGB Dashboard');
const zip = path.join(dist, `RGB-Dashboard-${pkg.version}-win-x64-portable.zip`);

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(app, { recursive: true });

const DEV_ONLY = new Set(['dev.js', 'build.js', 'screenshots.js', 'run-tests.js']);
const copy = (rel, filter) => fs.cpSync(path.join(root, rel), path.join(app, rel), { recursive: true, filter: filter || (() => true) });
copy('src'); copy('public'); copy('assets');
copy('tools', (src) => !DEV_ONLY.has(path.basename(src)));
copy(path.join('node_modules', 'gsap'));
for (const f of ['package.json', 'README.md', 'LICENSE', 'THIRD_PARTY.md']) fs.copyFileSync(path.join(root, f), path.join(app, f));

// Bundled Node.js runtime (+ its license, required when redistributing it)
fs.mkdirSync(path.join(app, 'runtime'));
fs.copyFileSync(process.execPath, path.join(app, 'runtime', 'node.exe'));
const nodeLicense = path.join(path.dirname(process.execPath), 'LICENSE');
if (fs.existsSync(nodeLicense)) fs.copyFileSync(nodeLicense, path.join(app, 'runtime', 'LICENSE.node.txt'));
else console.warn('Aviso: no encontré la licencia de Node.js junto a node.exe; agrégala a runtime\\ antes de distribuir.');

// Double-click launcher for the portable version
fs.writeFileSync(path.join(app, 'Abrir RGB Dashboard.vbs'),
  "' Abre RGB Dashboard (versión portable)\r\nSet fso = CreateObject(\"Scripting.FileSystemObject\")\r\n" +
  "CreateObject(\"WScript.Shell\").Run \"wscript.exe \"\"\" & fso.GetParentFolderName(WScript.ScriptFullName) & \"\\tools\\launch.vbs\"\"\", 0, False\r\n");

console.log(`Node ${process.version} incluido · comprimiendo…`);
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${app}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });

const size = (p) => { let s = 0; for (const e of fs.readdirSync(p, { withFileTypes: true })) s += e.isDirectory() ? size(path.join(p, e.name)) : fs.statSync(path.join(p, e.name)).size; return s; };
console.log(`Listo:\n  ${app}  (${(size(app) / 1048576).toFixed(1)} MB)\n  ${zip}  (${(fs.statSync(zip).size / 1048576).toFixed(1)} MB)`);
