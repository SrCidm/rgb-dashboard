// Optional sensors. Everything degrades gracefully: no NVIDIA GPU -> gpu values stay null.
const os = require('os');
const { execFile } = require('child_process');

const sensors = { gpuTemp: null, gpuUtil: null, cpu: null, gpuAvailable: null };

let gpuFails = 0;
function pollGpu() {
  if (gpuFails > 3) return;                         // no nvidia-smi on this PC: stop trying
  execFile('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (err, out) => {
    if (err) { gpuFails++; if (gpuFails > 3) sensors.gpuAvailable = false; return; }
    const [t, u] = String(out).trim().split(/\r?\n/)[0].split(',').map(x => parseFloat(x));
    if (!isNaN(t)) { sensors.gpuTemp = t; sensors.gpuAvailable = true; gpuFails = 0; }
    if (!isNaN(u)) sensors.gpuUtil = u;
  });
}

let lastCpu = os.cpus();
function pollCpu() {
  const cur = os.cpus(); let idle = 0, total = 0;
  cur.forEach((c, i) => {
    const p = (lastCpu[i] || c).times, q = c.times;
    total += Object.keys(q).reduce((s, k) => s + (q[k] - p[k]), 0);
    idle += q.idle - p.idle;
  });
  lastCpu = cur;
  if (total > 0) sensors.cpu = Math.round(100 * (1 - idle / total));
}

function startSensors(intervalMs = 2000) {
  pollGpu();
  setInterval(pollGpu, intervalMs).unref();
  setInterval(pollCpu, intervalMs).unref();
}

module.exports = { sensors, startSensors };
