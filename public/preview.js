// Live preview of every output, drawn from its kind: fan rings, LED strips, blocks (RAM/GPU/other).
// The whole background is tinted with the colors the LEDs are showing right now.
(() => {
  const cv = document.getElementById('preview'), ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let outputs = [], hit = [], hover = null, spin = 0, last = performance.now();
  const ambient = [[90, 60, 255], [0, 140, 255], [255, 40, 140]];

  function size() {
    const dpr = Math.min(devicePixelRatio, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', size); size();

  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const avg = (cs) => { if (!cs.length) return [0, 0, 0]; const s = [0, 0, 0]; cs.forEach(c => { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; }); return s.map(v => v / cs.length); };
  const vivid = (c) => { const m = Math.max(...c); return m < 12 ? null : c.map(v => v * 235 / m); };

  /** Area left of the side panel (or the top band on narrow windows). */
  function stageRect() {
    const panel = document.getElementById('panel'), hud = document.getElementById('hud');
    const wide = matchMedia('(min-width: 1101px)').matches;
    const top = 90, right = wide && panel ? innerWidth - panel.getBoundingClientRect().left + 10 : 0;
    const bottom = wide && hud ? innerHeight - hud.getBoundingClientRect().top + 10 : innerHeight * 0.48;
    return wide ? { x: 20, y: top, w: innerWidth - right - 40, h: innerHeight - top - bottom } : { x: 16, y: top, w: innerWidth - 32, h: innerHeight * 0.52 - top };
  }

  function layout(r) {
    // fans/blocks share a grid; strips get full-width rows at the bottom of the area
    const cells = outputs.filter(o => o.kind !== 'strip'), strips = outputs.filter(o => o.kind === 'strip');
    const stripH = Math.min(46, r.h * 0.12), areaH = r.h - strips.length * (stripH + 26);
    const n = Math.max(1, cells.length), cols = Math.min(n, Math.ceil(Math.sqrt(n * (r.w / Math.max(1, areaH))))), rows = Math.ceil(n / cols);
    // cap cell size so one or two outputs don't fill the whole screen, and center the grid
    const cw = Math.min(r.w / cols, 380), ch = Math.min(areaH / rows, 330), items = [];
    const x0 = r.x + (r.w - cw * cols) / 2, y0 = r.y + (areaH - ch * rows) / 2;
    cells.forEach((o, i) => {
      const row = Math.floor(i / cols), inRow = Math.min(cols, cells.length - row * cols);    // center a short last row
      items.push({ o, x: x0 + (cols - inRow) * cw / 2 + cw * (i % cols), y: y0 + ch * row, w: cw, h: ch });
    });
    const sw = Math.min(r.w, 960);
    strips.forEach((o, i) => items.push({ o, x: r.x + (r.w - sw) / 2, y: r.y + areaH + i * (stripH + 26) + 8, w: sw, h: stripH }));
    return items;
  }

  function drawFanCluster(it, t) {
    const { o } = it, rings = Math.max(1, o.rings || 1), per = Math.ceil(o.colors.length / rings);
    const cols = Math.min(rings, 3), rws = Math.ceil(rings / cols);
    const R = Math.max(14, Math.min((it.w / cols) * 0.34, ((it.h - 30) / rws) * 0.36));
    for (let k = 0; k < rings; k++) {
      const cx = it.x + it.w / 2 + ((k % cols) - (cols - 1) / 2) * R * 2.7, cy = it.y + (it.h - 26) / 2 + (Math.floor(k / cols) - (rws - 1) / 2) * R * 2.7;
      const ring = o.colors.slice(k * per, k * per + per), a = avg(ring);
      const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.2); g.addColorStop(0, rgb(a, 0.35)); g.addColorStop(1, rgb(a, 0)); ctx.fillStyle = g; ctx.fillRect(cx - R * 2.4, cy - R * 2.4, R * 4.8, R * 4.8);
      ctx.beginPath(); ctx.arc(cx, cy, R + 14, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(t / 380 + k);
      ctx.fillStyle = rgb(a.map(v => 30 + v * 0.18), 0.9);
      for (let b = 0; b < 7; b++) { ctx.rotate(Math.PI * 2 / 7); ctx.beginPath(); ctx.ellipse(R * 0.45, 0, R * 0.4, R * 0.13, 0.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.2, 0, Math.PI * 2); ctx.fillStyle = '#1b1d27'; ctx.fill();
      const dot = Math.max(2.5, Math.min(8, (Math.PI * 2 * R) / Math.max(1, per) * 0.3));
      ring.forEach((c, i) => {
        const ang = (i / ring.length) * Math.PI * 2 - Math.PI / 2, x = cx + Math.cos(ang) * (R + 7), y = cy + Math.sin(ang) * (R + 7);
        ctx.shadowColor = rgb(c); ctx.shadowBlur = 18; ctx.fillStyle = rgb(c); ctx.beginPath(); ctx.arc(x, y, dot, 0, Math.PI * 2); ctx.fill();
      });
      ctx.shadowBlur = 0;
    }
    label(it, it.y + it.h - 8);
  }
  function drawStrip(it) {
    const { o } = it, n = Math.max(1, o.colors.length), w = it.w / n, a = avg(o.colors);
    ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.beginPath(); ctx.roundRect(it.x, it.y, it.w, it.h * 0.5, 10); ctx.fill();
    o.colors.forEach((c, i) => { ctx.shadowColor = rgb(c); ctx.shadowBlur = 16; ctx.fillStyle = rgb(c); ctx.fillRect(it.x + i * w + w * 0.15, it.y + it.h * 0.12, Math.max(1.5, w * 0.7), it.h * 0.26); });
    ctx.shadowBlur = 0;
    const g = ctx.createLinearGradient(0, it.y, 0, it.y + it.h); g.addColorStop(0, rgb(a, 0.25)); g.addColorStop(1, rgb(a, 0)); ctx.fillStyle = g; ctx.fillRect(it.x, it.y + it.h * 0.5, it.w, it.h * 0.5);
    label(it, it.y + it.h + 12);
  }
  function drawBlock(it) {
    const { o } = it, n = Math.max(1, o.colors.length), cols = Math.min(n, Math.max(1, Math.round(Math.sqrt(n * 3)))), rows = Math.ceil(n / cols);
    const bw = Math.min(it.w * 0.7, 300), bh = Math.min((it.h - 30) * 0.5, 140), x0 = it.x + (it.w - bw) / 2, y0 = it.y + (it.h - 30 - bh) / 2;
    ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.roundRect(x0 - 10, y0 - 10, bw + 20, bh + 20, 14); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.stroke();
    const cw = bw / cols, ch = bh / rows;
    o.colors.forEach((c, i) => { ctx.shadowColor = rgb(c); ctx.shadowBlur = 16; ctx.fillStyle = rgb(c); ctx.beginPath(); ctx.roundRect(x0 + (i % cols) * cw + 2, y0 + Math.floor(i / cols) * ch + 2, cw - 4, ch - 4, 4); ctx.fill(); });
    ctx.shadowBlur = 0;
    label(it, it.y + it.h - 8);
  }
  function label(it, y) {
    ctx.font = '600 13px -apple-system, "Segoe UI", system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = hover === it.o.id ? 'rgba(255,255,255,.95)' : 'rgba(235,235,245,.6)';
    ctx.fillText(it.o.name, it.x + it.w / 2, y);
  }

  function frame(t) {
    const dt = t - last; last = t; if (!reduce) spin += dt;
    const W = innerWidth, H = innerHeight;
    ctx.clearRect(0, 0, W, H);
    // ambient background from the live LED colors
    // most saturated LED of each output (averaging mixes e.g. red+green into olive, rainbow into grey)
    const sat = (c) => (Math.max(...c) - Math.min(...c) + 20) * Math.max(...c);
    const doms = outputs.map(o => o.colors.length ? vivid(o.colors.reduce((a, c) => sat(c) > sat(a) ? c : a, o.colors[0])) : null).filter(Boolean);
    for (let k = 0; k < 3; k++) { const target = doms[k % Math.max(1, doms.length)] || [40, 30, 90]; ambient[k] = ambient[k].map((v, i) => v + (target[i] - v) * 0.04); }
    ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, W, H);
    [[0.25, 0.25, 0.6], [0.65, 0.7, 0.55], [0.45, 0.45, 0.4]].forEach(([fx, fy, rr], k) => {
      const x = W * fx + Math.sin(t / 7000 + k * 2) * W * 0.05, y = H * fy + Math.cos(t / 9000 + k) * H * 0.05, r = Math.max(W, H) * rr;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgb(ambient[k], doms.length ? 0.24 : 0.16)); g.addColorStop(1, rgb(ambient[k], 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    });
    const r = stageRect();
    hit = layout(r);
    hit.forEach(it => it.o.kind === 'strip' ? drawStrip(it) : it.o.kind === 'fan' ? drawFanCluster(it, spin) : drawBlock(it));
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // click an output in the preview -> open its settings
  const at = (e) => hit.find(it => e.clientX >= it.x && e.clientX <= it.x + it.w && e.clientY >= it.y && e.clientY <= it.y + it.h + 16);
  const tip = document.getElementById('tip');
  const KIND = { fan: 'Ventilador', strip: 'Tira LED', other: 'Otro' };
  cv.addEventListener('pointermove', (e) => {
    const it = at(e); hover = it ? it.o.id : null; cv.style.cursor = it ? 'pointer' : 'default';
    if (!tip) return;
    if (!it) { tip.classList.add('hidden'); return; }
    const o = it.o, kind = o.kind === 'fan' && o.rings > 1 ? `${o.rings} ventiladores en cadena` : KIND[o.kind] || '';
    tip.innerHTML = `<b></b><span></span>`;
    tip.querySelector('b').textContent = o.name;
    tip.querySelector('span').textContent = `${kind} · ${o.colors.length} LEDs · clic para editar`;
    tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px';
    tip.classList.remove('hidden');
  });
  cv.addEventListener('pointerleave', () => tip && tip.classList.add('hidden'));
  cv.addEventListener('click', (e) => { const it = at(e); if (it && window.openOutput) window.openOutput(it.o.id); });

  window.PREVIEW = { set(list) { outputs = list || []; } };
})();
