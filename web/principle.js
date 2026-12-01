// "어떤 원리일까?" overlay (P key). Draws what photo.js computed, on a 2D canvas over the game:
//   screen rectangle R of every animal on screen (main subject: thick solid, others: dashed),
//   the 4 rule-of-thirds points, the line from R's centre to the nearest one,
//   the 5 occlusion samples (circle = visible, cross = blocked),
// and a panel with the formula filled in. Shapes and words carry the meaning, not only color.
// The overlay is a separate canvas, so photos (WebGL canvas) never include it.
import { JUDGE } from './judge.js';

export class Principle {
  static MAIN = '#ffd35c';
  static OTHER = 'rgba(255, 255, 255, 0.85)';
  static OK = '#7CFC9A';
  static BLOCKED = '#ff6b6b';

  constructor(canvas, panel) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.panel = panel;
    this.on = false;
  }
  toggle() {
    this.on = !this.on;
    this.panel.hidden = !this.on;
    this.idle();
  }
  // principle mode on, but not looking through the viewfinder
  idle() {
    this.clear();
    this.drawn = false;
    if (this.on) this.panel.innerHTML = '<b>어떤 원리일까?</b> (P로 끄기)<br>우클릭으로 뷰파인더를 열면 판정 과정이 실시간으로 보여요.';
  }
  clear() {
    const c = this.canvas;
    if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
    this.ctx.clearRect(0, 0, c.width, c.height);
  }
  // NDC [-1, 1] -> canvas pixels (y grows downward)
  px([x, y]) { return [(x + 1) / 2 * this.canvas.width, (1 - y) / 2 * this.canvas.height]; }

  draw(result) {
    this.clear();
    this.drawn = true;
    const g = this.ctx;
    g.lineJoin = 'round';
    g.font = "15px 'Simsimche', system-ui, sans-serif";

    // rule-of-thirds points (only the lower two count for C구도)
    for (const x of [-1 / 3, 1 / 3]) for (const y of [-1 / 3]) {
      const [u, v] = this.px([x, y]);
      g.strokeStyle = Principle.OTHER; g.lineWidth = 1.5;
      g.beginPath(); g.arc(u, v, 5, 0, 2 * Math.PI); g.stroke();
    }

    const all = result.all ?? [];
    for (const r of all) if (r !== result) this.rect(r, false);
    if (!result.rect) { this.text(result, all); return; }
    this.rect(result, true);

    // composition: centre (dot) -> nearest thirds point (double circle)
    const [cx, cy] = this.px(result.center), [tx, ty] = this.px(result.thirds);
    g.strokeStyle = Principle.MAIN; g.lineWidth = 2; g.setLineDash([6, 4]);
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
    g.fillStyle = Principle.MAIN;
    g.beginPath(); g.arc(cx, cy, 4, 0, 2 * Math.PI); g.fill();
    g.beginPath(); g.arc(tx, ty, 9, 0, 2 * Math.PI); g.stroke();

    // occlusion samples
    for (const s of result.samples) {
      if (!s.ndc) continue;
      const [u, v] = this.px(s.ndc);
      g.lineWidth = 2.5;
      if (s.visible) {
        g.strokeStyle = Principle.OK;
        g.beginPath(); g.arc(u, v, 6, 0, 2 * Math.PI); g.stroke();
      } else {
        g.strokeStyle = Principle.BLOCKED;
        g.beginPath(); g.moveTo(u - 6, v - 6); g.lineTo(u + 6, v + 6); g.moveTo(u + 6, v - 6); g.lineTo(u - 6, v + 6); g.stroke();
      }
    }
    this.text(result, all);
  }

  rect(r, main) {
    const g = this.ctx;
    const [x0, y0] = this.px([r.rect.left, r.rect.top]), [x1, y1] = this.px([r.rect.right, r.rect.bottom]);
    g.strokeStyle = main ? Principle.MAIN : Principle.OTHER;
    g.lineWidth = main ? 3 : 1.5;
    g.setLineDash(main ? [] : [7, 5]);
    g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    g.setLineDash([]);
    const label = `${main ? '★ ' : ''}${r.name} ${r.score}점`;
    const lx = Math.max(4, Math.min(x0, this.canvas.width - 140)), ly = Math.max(18, y0 - 6);
    g.fillStyle = 'rgba(20, 30, 40, 0.7)';
    g.fillRect(lx - 3, ly - 15, g.measureText(label).width + 6, 19);
    g.fillStyle = main ? Principle.MAIN : '#fff';
    g.fillText(label, lx, ly);
  }

  text(r, all) {
    if (!r.coeffs) {
      this.panel.innerHTML = '<b>어떤 원리일까?</b><br>화면 안(잘림 0.3 이상)에 들어온 동물이 없어요 → <b>피사체 없음</b>.<br>' +
        '화면 밖 동물은 ray를 쏘기 전에 먼저 제외해요.';
      return;
    }
    const k = r.coeffs, f = (v) => v.toFixed(2);
    const seen = r.samples.filter((s) => s.visible).length;
    const pct = Math.round(100 * (r.rect ? areaOf(r.rect) : 0));
    this.panel.innerHTML = [
      `<b>어떤 원리일까?</b> 주인공 ★ ${r.name} (화면 안 동물 ${all.length}마리)`,
      '① 투영: 상자 꼭짓점 8개 × 투영·뷰 행렬 → ÷w → NDC → 네모 R',
      `② 잘림 = 화면 안 넓이 ÷ R 넓이 = <b>${f(k.cut)}</b>`,
      `③ 크기 = 화면의 <b>${pct}%</b> (20~50%면 ✓, 10~70%면 △)`,
      `④ 구도 = R 중심 ● ↔ 아래 교차점 ◎ 거리 → <b>${f(k.comp)}</b>`,
      `⑤ 가림 = ray 5개 중 ○ ${seen}개 안 가려짐, ✕ ${5 - seen}개 가려짐 → <b>${f(k.occ)}</b>`,
      ...(r.occStats ? [r.occStats.grid
        ? `　격자 8 m: ray ${r.occStats.rays}개가 칸 ${r.occStats.cells}개만 지나며 상자 <b>${r.occStats.tests}번</b> 검사 (전부 검사면 최대 ${r.occStats.rays * r.occStats.boxes}번)`
        : `　전부 검사: ray ${r.occStats.rays}개 × 상자 ${r.occStats.boxes}개 → <b>${r.occStats.tests}번</b> 검사`] : []),
      ...(r.face !== undefined ? [`⑥ 눈맞춤 = 동물이 보는 방향과 카메라 쪽 사이 각 (${JUDGE.FACE_FULL}° 안이면 1, 옆·뒤면 0) → <b>${f(r.face)}</b>`] : []),
      r.checks
        ? `점수 = ${r.checks.map((c) => `${c.mark}${c.label} ${c.pts}`).join(' + ')} = <b>${r.score}</b> / 100` +
          (r.coeffs.occ === 0 ? ' (완전히 가려져서 0점)' : '')
        : `점수 = <b>${r.score}</b>`,
    ].join('<br>');
  }
}

// share of the screen covered by the on-screen part of R (NDC screen area = 4)
function areaOf(R) {
  const w = Math.max(0, Math.min(1, R.right) - Math.max(-1, R.left));
  const h = Math.max(0, Math.min(1, R.top) - Math.max(-1, R.bottom));
  return (w * h) / 4;
}
