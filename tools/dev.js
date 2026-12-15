// Development mode: fake OpenRGB (simulator) + dashboard, with data in ./data so nothing touches real hardware.
// Usage: npm run dev   ->  http://localhost:7788
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const sim = require(path.join(root, 'sim', 'openrgb-sim.js')).start(6743);
sim.server.on('listening', () => {
  console.log('Simulador de OpenRGB en 127.0.0.1:6743');
  const srv = spawn(process.execPath, [path.join(root, 'src', 'server.js'), '--port', '7788', '--openrgb-port', '6743', '--data', path.join(root, 'data')], { stdio: 'inherit' });
  srv.on('exit', (c) => process.exit(c || 0));
});
