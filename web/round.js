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
  static GROUP_MIN = 30;       // an animal counts in a group shot if its base score is at least this
  static GROUP_MULT = 1.5;     // 2 or more such animals in one photo
  static ACTION_BONUS = 100;   // the dog carrying the ball is the main subject
  static SPECIES = 9;

  constructor() {
    this.state = 'title';      // title | play | result
    this.onStart = [];         // observers: (round)
    this.onEnd = [];           // observers: (round)
    this.onPhoto = [];         // observers: (round, entry)
    this.reset();
  }
  reset() {
    this.time = Round.TIME;
    this.film = Round.FILM;
    this.total = 0;
    this.shots = [];           // { score, bonus, advice, tags, shot }
    this.species = new Set();  // species photographed as the main subject (score > 0)
    this.endIn = null;
  }
  start() {
    this.reset();
    this.state = 'play';
    for (const f of this.onStart) f(this);
  }
  get playing() { return this.state === 'play'; }
  canShoot() { return this.playing && this.film > 0; }

  // a photo was taken: result is what scorePhoto returned, shot = { url, ready, ... },
  // action = true if the main subject was doing something (main.js: the dog carrying the ball)
  addPhoto(result, shot, action = false) {
    const r = typeof result === 'number' ? { score: result } : (result ?? { score: 0 });
    let score = Math.round(r.score ?? 0);
    if (!Number.isFinite(score)) score = 0;   // e.g. a 0-size canvas for one frame: never break the total
    const tags = [];           // text labels shown in the popup and the result (not color only)
    // group shot: 2+ animals that are each reasonably well taken
    const group = (r.all ?? []).filter((a) => (a.base ?? 0) >= Round.GROUP_MIN).length;
    if (score > 0 && group >= 2) { score = Math.round(score * Round.GROUP_MULT); tags.push(`단체샷 ${group}마리 ×${Round.GROUP_MULT}`); }
    // best shot is judged before the rarity multiplier (base), so a small rare animal is not one
    let bonus = (r.base ?? score) >= Round.BEST_SHOT ? Round.BEST_BONUS : 0;
    if (bonus) tags.push(`★ 인생샷! +${Round.BEST_BONUS}`);
    if (score > 0 && action) { bonus += Round.ACTION_BONUS; tags.push(`액션샷 +${Round.ACTION_BONUS}`); }
    const isNew = score > 0 && r.species && !this.species.has(r.species);
    if (score > 0 && r.species) this.species.add(r.species);
    if (isNew) tags.push(`새 종류 ${this.species.size}/${Round.SPECIES}`);
    const entry = { score, bonus, advice: r.advice ?? '', tags, best: (r.base ?? score) >= Round.BEST_SHOT, shot };
    this.shots.push(entry);
    this.total += score + bonus;
    this.film--;
    if (this.film === 0) this.endIn = Round.END_DELAY;
    for (const f of this.onPhoto) f(this, entry);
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
    this.$('kinds').textContent = r.species.size;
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
    el.querySelector('.bonus').textContent = entry.tags.join(' · ');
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
    this.$('res-count').textContent = `${r.shots.length}장 찍음 · 찍은 종류 ${r.species.size}/${Round.SPECIES}`;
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
      cap.textContent = `${i + 1}위 · ${e.score}점${e.bonus ? ` +${e.bonus}` : ''}${e.tags.length ? ` (${e.tags.join(', ')})` : ''}${e.advice ? ` · ${e.advice}` : ''}`;
      fig.append(img, cap);
      list.append(fig);
      e.shot.ready.then(() => { img.src = e.shot.url; });   // the JPEG is encoded asynchronously
    });
    this.$('result').hidden = false;
  }
}
