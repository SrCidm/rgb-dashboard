# Third-party software

| Component | Use | License |
|---|---|---|
| [OpenRGB](https://openrgb.org) | Talks to the RGB hardware. **Not bundled**: RGB Dashboard is a separate program that connects to OpenRGB's SDK server over TCP. Users install OpenRGB themselves. | GPL-2.0 |
| [GSAP](https://gsap.com) (installed from npm) | UI animations (core, ScrollTrigger, SplitText, Draggable, Flip) | GSAP Standard "No Charge" License — <https://gsap.com/standard-license> |
| [Lucide](https://lucide.dev) | Icon shapes (inline SVG, some adapted) | ISC |
| [Node.js](https://nodejs.org) | Runtime | MIT |

The OpenRGB SDK protocol client in `src/openrgb.js` and the simulator in `sim/` are original implementations written for this project.
