// One round: 60 seconds, 10 frames of film. Title -> play -> result -> play again.
// Round keeps the rules and numbers; RoundView draws the HUD line, the score popup and the
// result screen (DOM elements in index.html). main.js connects them.
//
// scorePhoto (photo.js) may return a number, or an object with at least { score } and
// optionally { base, advice }. score already has the rarity multiplier (photo.js); base is
// the score before it (0..100) and decides the best shot. Only the bonus is added here.

export class Round {
  static TIME = 60;            // s
  static FILM = 10;            // photos per round
  static BEST_SHOT = 90;       // score at or above this is a best shot ("인생샷")
  static BEST_BONUS = 200;
  static END_DELAY = 1.6;      // s to read the last popup after the film runs out

  constructor() {
    this.state = 'title';      // title | play | result
    this.onStart = [];         // observers: (round)
    this.onEnd = [];           // observers: (round)
    this.reset();
  }
  reset() {
    this.time = Round.TIME;
    this.film = Round.FILM;
    this.total = 0;
    this.shots = [];           // { score, bonus, advice, shot }
    this.endIn = null;
  }
  start() {
    this.reset();
    this.state = 'play';
    for (const f of this.onStart) f(this);
  }
  get playing() { return this.state === 'play'; }
  canShoot() { return this.playing && this.film > 0; }

  // a photo was taken: result is what scorePhoto returned, shot = { url, ready, ... }
  addPhoto(result, shot) {
    const r = typeof result === 'number' ? { score: result } : (result ?? { score: 0 });
    const score = Math.round(r.score ?? 0);
    // best shot is judged before the rarity multiplier (base), so a small rare animal is not one
    const bonus = (r.base ?? score) >= Round.BEST_SHOT ? Round.BEST_BONUS : 0;
    const entry = { score, bonus, advice: r.advice ?? '', shot };
    this.shots.push(entry);
    this.total += score + bonus;
    this.film--;
    if (this.film === 0) this.endIn = Round.END_DELAY;
    return entry;
  }
  update(dt) {
    if (!this.playing) return;
    this.time = Math.max(0, this.time - dt);
    if (this.endIn !== null) this.endIn -= dt;
    if (this.time === 0 || (this.endIn !== null && this.endIn <= 0)) this.end();
  }
  end() {
    this.state = 'result';
    for (const f of this.onEnd) f(this);
  }
  best(n = 3) {
    return [...this.shots].sort((a, b) => (b.score + b.bonus) - (a.score + a.bonus)).slice(0, n);
  }
}

export class RoundView {
  static POPUP_TIME = 1800;    // ms

  constructor(round) {
    this.round = round;
    this.$ = (id) => document.getElementById(id);
    this.popupTimer = null;
  }
  // HUD line: time left, film left, total (text, so it never relies on color)
  hud() {
    const r = this.round;
    this.$('time').textContent = Math.ceil(r.time);
    this.$('film').textContent = r.film;
    this.$('total').textContent = r.total;
    this.$('round').classList.toggle('low', r.playing && r.time <= 10);
  }
  showTitle(bestEver) {
    this.$('title-best').textContent = bestEver > 0 ? `최고 점수 ${bestEver}점` : '';
    this.$('title').hidden = false;
    this.$('result').hidden = true;
  }
  hideScreens() {
    this.$('title').hidden = true;
    this.$('result').hidden = true;
    this.$('popup').hidden = true;
  }
  popup(entry) {
    const el = this.$('popup');
    el.querySelector('.score').textContent = `${entry.score}점`;
    el.querySelector('.advice').textContent = entry.advice;
    el.querySelector('.bonus').textContent = entry.bonus ? `★ 인생샷! +${entry.bonus}` : '';
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;       // restart the fade
    el.classList.add('show');
    clearTimeout(this.popupTimer);
    this.popupTimer = setTimeout(() => { el.hidden = true; }, RoundView.POPUP_TIME);
  }
  async showResult(newRecord) {
    const r = this.round;
    this.$('popup').hidden = true;
    this.$('res-total').textContent = r.total;
    this.$('res-count').textContent = `${r.shots.length}장 찍음`;
    this.$('res-record').textContent = newRecord ? '★ 새 최고 점수!' : '';
    const list = this.$('res-best');
    list.replaceChildren();
    const best = r.best(3);
    if (best.length === 0) {
      const p = document.createElement('p');
      p.textContent = '찍은 사진이 없어요. 우클릭으로 뷰파인더를 열고 좌클릭으로 찍어 보세요.';
      list.append(p);
    }
    best.forEach((e, i) => {
      const fig = document.createElement('figure');
      const img = document.createElement('img');
      img.alt = `베스트 ${i + 1}: ${e.score}점`;
      const cap = document.createElement('figcaption');
      cap.textContent = `${i + 1}위 · ${e.score}점${e.bonus ? ` ★ +${e.bonus}` : ''}${e.advice ? ` · ${e.advice}` : ''}`;
      fig.append(img, cap);
      list.append(fig);
      e.shot.ready.then(() => { img.src = e.shot.url; });   // the JPEG is encoded asynchronously
    });
    this.$('result').hidden = false;
  }
}
