// Motion layer (GSAP): entrance choreography, tab reveals, split-text titles, magnetic tiles,
// scroll reveals inside the side panel and drag-to-reorder presets. Everything respects reduced motion.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger.js';
import { SplitText } from 'gsap/SplitText.js';
import { Draggable } from 'gsap/Draggable.js';
import { Flip } from 'gsap/Flip.js';

gsap.registerPlugin(ScrollTrigger, SplitText, Draggable, Flip);
gsap.defaults({ ease: 'expo.out', duration: 0.9 });
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const mm = gsap.matchMedia();
mm.add({ full: '(prefers-reduced-motion: no-preference)', red: '(prefers-reduced-motion: reduce)' }, (ctx) => {
  document.documentElement.classList.remove('js-motion');
  if (ctx.conditions.red) return;
  gsap.timeline()
    .from('#preview', { autoAlpha: 0, duration: 1.4, ease: 'power2.out' }, 0)
    .from('header', { autoAlpha: 0, y: -30, duration: 1 }, 0.2)
    .from('#panel', { autoAlpha: 0, x: 70, scale: 0.97, filter: 'blur(10px)', duration: 1.2, clearProps: 'filter' }, 0.4)
    .from('#hud', { autoAlpha: 0, y: 50, filter: 'blur(10px)', duration: 1.1, clearProps: 'filter' }, 0.6)
    .add(() => revealTab($('#panelBody .tab:not(.hidden)')), 0.7);

  const magnets = new WeakMap();
  document.addEventListener('pointermove', (e) => {
    const tile = e.target.closest && e.target.closest('.mode'); if (!tile) return;
    let m = magnets.get(tile);
    if (!m) {
      m = { x: gsap.quickTo(tile, 'x', { duration: 0.5, ease: 'power3.out' }), y: gsap.quickTo(tile, 'y', { duration: 0.5, ease: 'power3.out' }) };
      magnets.set(tile, m);
      tile.addEventListener('pointerleave', () => gsap.to(tile, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, 0.35)', overwrite: 'auto' }));
    }
    const r = tile.getBoundingClientRect();
    m.x((e.clientX - (r.left + r.width / 2)) * 0.16); m.y((e.clientY - (r.top + r.height / 2)) * 0.16 - 2);
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest && e.target.closest('.mode, .btn, .preset, .sw, .tabs button');
    if (t) gsap.fromTo(t, { scale: 0.93 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)', overwrite: 'auto' });
  });
});

function revealTab(tab) {
  if (!tab || reduce()) return;
  gsap.fromTo($$(':scope > section:not(.hidden)', tab), { autoAlpha: 0, y: 26, filter: 'blur(6px)' }, { autoAlpha: 1, y: 0, filter: 'blur(0px)', stagger: 0.07, duration: 0.8, clearProps: 'filter,transform', overwrite: true });
}
document.addEventListener('rgb:tab', (e) => { revealTab($(`#panelBody .tab[data-tab="${e.detail.tab}"]`)); requestAnimationFrame(() => ScrollTrigger.refresh()); });
ScrollTrigger.batch('#panelBody .pcard', {
  scroller: '#panelBody', start: 'top 96%',
  onEnter: (b) => { if (!reduce()) gsap.fromTo(b, { y: 18, autoAlpha: 0.4 }, { y: 0, autoAlpha: 1, stagger: 0.06, duration: 0.6, overwrite: 'auto', clearProps: 'transform' }); },
});

// effect title: characters cascade in
let split = null;
document.addEventListener('rgb:hero', () => {
  const txt = $('#heroTitle .txt'), badge = $('#heroTitle .badge');
  if (!txt || reduce()) return;
  if (split) split.revert();
  split = SplitText.create(txt, { type: 'chars', mask: 'chars' });
  gsap.from(split.chars, { yPercent: 110, rotate: 8, autoAlpha: 0, stagger: 0.028, duration: 0.9 });
  if (badge) gsap.from(badge, { scale: 0.3, rotate: -40, autoAlpha: 0, duration: 1, ease: 'back.out(2.2)' });
});
document.addEventListener('rgb:mode', () => {
  const panel = $$('.cfg').find(c => !c.classList.contains('hidden'));
  if (panel && !reduce()) gsap.fromTo(panel, { y: 22, autoAlpha: 0, filter: 'blur(8px)' }, { y: 0, autoAlpha: 1, filter: 'blur(0px)', duration: 0.8, clearProps: 'filter,transform' });
});

// drag the grip to reorder (Draggable + Flip) — used for presets and for outputs
function makeSortable(containerSel, itemSel, type, onOrder) {
  let draggables = [];
  return function setup() {
    draggables.forEach(d => d.kill()); draggables = [];
    const box = $(containerSel); if (!box) return;
    const items = $$(itemSel, box);
    items.forEach(item => {
      const grip = $('.grip', item); if (!grip) return;
      let target = null;
      draggables.push(Draggable.create(item, {
        trigger: grip, type, zIndexBoost: true,
        onPress() { gsap.to(item, { scale: 1.04, duration: 0.3, ease: 'power2.out' }); },
        onDrag() { target = null; for (const o of items) { if (o === item) continue; const hit = this.hitTest(o, '45%'); o.classList.toggle('drop-target', hit); if (hit) target = o; } },
        onRelease() {
          items.forEach(c => c.classList.remove('drop-target'));
          if (!target) { gsap.to(item, { x: 0, y: 0, scale: 1, duration: 0.7, ease: 'elastic.out(1, 0.5)' }); return; }
          const st = Flip.getState(items), all = $$(itemSel, box);
          if (all.indexOf(item) < all.indexOf(target)) target.after(item); else target.before(item);
          gsap.set(item, { x: 0, y: 0, scale: 1 });
          Flip.from(st, { duration: 0.6, ease: 'power3.inOut', onComplete: () => onOrder($$(itemSel, box)) });
        },
      })[0]);
    });
  };
}
const setupPresetDrag = makeSortable('#presets', '.preset', 'x,y', (cards) =>
  fetch('/api/presets/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names: cards.map(c => c.dataset.name) }) })
    .then(r => r.json()).then(list => window.loadPresets && window.loadPresets(list, true)));
const setupOutputDrag = makeSortable('#outOrder', '.order-item', 'y', (rows) => window.saveOutputOrder && window.saveOutputOrder(rows.map(r => r.dataset.id)));
document.addEventListener('rgb:presets', setupPresetDrag);
document.addEventListener('rgb:order', setupOutputDrag);
setupPresetDrag();

// welcome wizard: glass box pops in
document.addEventListener('rgb:wizard', () => {
  if (reduce()) return;
  gsap.fromTo('#wizard .wbox', { autoAlpha: 0, y: 40, scale: 0.94, filter: 'blur(10px)' }, { autoAlpha: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: 0.9, ease: 'expo.out', clearProps: 'filter,transform' });
});
