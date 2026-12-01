// Compass bar (top of the screen): a horizontal strip that scrolls with the view direction.
// Direction letters and ticks every 15°, a ▼ mark at the centre (where the camera looks), and the
// animals of the open requests drawn as their emoji at their bearing, with the distance under them.
// Targets outside the visible range stick to the nearest edge with an arrow (◀ / ▶).
// No panel behind it: everything is white with a dark outline, so it reads over sky and grass.
// Bearing: angle clockwise from north (−z), like the minimap and the request compass text.

const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const TAU = Math.PI * 2;
const wrap = (a) => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;   // -> [-π, π)

// text with a dark outline (the fill style is set by the caller)
function outlined(ctx, text, x, y) {
  ctx.save();
  ctx.strokeStyle = CompassBar.OUTLINE;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.restore();
  ctx.fillText(text, x, y);
}

export class CompassBar {
  static RANGE = Math.PI * 100 / 180;   // half of the visible angle (±100°)
  static W = 320;                        // drawing units (everything below is laid out in these)
  static H = 68;
  static SCALE = 1.25;                   // on-screen size = W×SCALE by H×SCALE CSS px (index.html #compass: 400 × 85),
                                         // as wide as before so the request board does not cover more of it
  static INK = '#ffffff';
  static SOFT = 'rgba(255, 255, 255, 0.7)';
  static ACCENT = '#ffcf5a';
  static OUTLINE = 'rgba(25, 15, 8, 0.75)';

  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 0;
  }
  // bearing of the direction (dx, dz) on the ground
  static bearing(dx, dz) { return Math.atan2(dx, -dz); }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2) * CompassBar.SCALE;   // canvas pixels per drawing unit
    if (dpr === this.dpr) return;
    this.dpr = dpr;
    this.canvas.width = Math.round(CompassBar.W * dpr);
    this.canvas.height = Math.round(CompassBar.H * dpr);
  }
  // heading: bearing the camera looks at; targets: [{ icon, bearing, dist }]
  draw(heading, targets) {
    this.resize();
    const { ctx } = this, C = CompassBar, W = C.W, mid = W / 2, px = (mid - 26) / C.RANGE;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, C.H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    // ticks every 15°, letters every 45°
    for (let i = 0; i < 24; i++) {
      const a = (i * 15 * Math.PI) / 180;
      const rel = wrap(a - heading);
      if (Math.abs(rel) > C.RANGE) continue;
      const x = mid + rel * px;
      const major = i % 3 === 0;
      ctx.fillStyle = C.OUTLINE;
      ctx.fillRect(x - 2, 1, 4, major ? 11 : 8);
      ctx.fillStyle = major ? C.INK : C.SOFT;
      ctx.fillRect(x - 1, 2, 2, major ? 9 : 6);
      if (major) {
        ctx.font = `bold 15px 'YPairing', system-ui, sans-serif`;
        ctx.fillStyle = i === 0 ? C.ACCENT : C.INK;        // north also has its own letter, not only color
        outlined(ctx, DIRS[i / 3], x, 27);
      }
    }
    // where the camera looks
    ctx.fillStyle = C.ACCENT;
    ctx.strokeStyle = C.OUTLINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mid - 8, 1); ctx.lineTo(mid + 8, 1); ctx.lineTo(mid, 12);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    // request animals, the nearest drawn last (on top)
    for (const t of [...targets].sort((a, b) => b.dist - a.dist)) {
      const rel = wrap(t.bearing - heading);
      const off = Math.abs(rel) > C.RANGE;
      const x = mid + Math.max(-C.RANGE, Math.min(C.RANGE, rel)) * px;
      ctx.font = "20px 'Segoe UI Emoji', 'Apple Color Emoji', system-ui, sans-serif";
      ctx.fillText(t.icon, x, 50);
      ctx.font = "bold 13px 'Simsimche', system-ui, sans-serif";
      ctx.fillStyle = C.INK;
      const label = t.dist < 4 ? '근처!' : `${Math.round(t.dist)}m`;
      if (off) outlined(ctx, rel < 0 ? `◀ ${label}` : `${label} ▶`, x + (rel < 0 ? 4 : -4), 64);
      else outlined(ctx, label, x, 64);
    }
  }
}
