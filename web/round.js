// One round. Two modes: 'mission' (photo requests, no time limit, unlimited film, the clock counts up)
// and 'timed' (60 seconds, 10 frames of film). Title -> play -> result -> play again.
// Round keeps the rules and numbers; RoundView draws the HUD line, the score popup and the
// result screen (DOM elements in index.html). main.js connects them.
// Photos are shown as polaroids: the score popup develops the photo like instant film, and the
// result screen pins the photos on a cork board (the album).
//
// judgePhoto (judge.js) may return a number, or an object with at least { score } and
// optionally { advice, checks, all }. score is the photo's points out of 100 (the 5-item
// checklist). Bonuses are added on top and always shown as separate tags.

import { SPECIES_ICON } from './missions.js';

export class Round {
  static TIME = 60;            // s
  static FILM = 10;            // photos per round
  static MAX = 100;            // one photo scores at most this
  static BEST_SHOT = 100;      // every checklist item ✓ is a best shot ("인생샷")
  static BEST_BONUS = 50;
  static END_DELAY = 1.6;      // s to read the last popup after the film runs out
  static GROUP_MIN = 40;       // an animal counts in a group shot if its own score is at least this
  static GROUP_BONUS = 30;     // 2 or more such animals in one photo
  static ACTION_BONUS = 30;    // the main subject is doing something cute (dog with the ball, a reaction to a wave)
  static SPECIES = 9;

  constructor() {
    this.state = 'title';      // title | play | result
    this.mode = 'mission';     // mission | timed
    this.onStart = [];         // observers: (round)
    this.onEnd = [];           // observers: (round)
    this.onPhoto = [];         // observers: (round, entry)
    this.reset();
  }
  reset() {
    this.time = this.timed ? Round.TIME : 0;      // timed: seconds left, mission: seconds played
    this.film = this.timed ? Round.FILM : Infinity;
    this.total = 0;
    this.shots = [];           // { score, bonus, advice, tags, shot }
    this.species = new Set();  // species photographed as the main subject (score > 0)
    this.endIn = null;
  }
  start(mode = this.mode) {
    this.mode = mode;
    this.reset();
    this.state = 'play';
    for (const f of this.onStart) f(this);
  }
  get playing() { return this.state === 'play'; }
  get timed() { return this.mode === 'timed'; }
  canShoot() { return this.playing && this.film > 0; }

  // a photo was taken: result is what scorePhoto returned, shot = { url, ready, ... },
  // action = false, or what the main subject was doing (main.js): a label such as '콩콩 토끼'
  //          (a reaction to a wave), or { tag, hash: [words] } (the dog with the ball); true -> '액션샷'
  addPhoto(result, shot, action = false) {
    const r = typeof result === 'number' ? { score: result } : (result ?? { score: 0 });
    let score = Math.min(Round.MAX, Math.round(r.score ?? 0));
    if (!Number.isFinite(score)) score = 0;   // e.g. a 0-size canvas for one frame: never break the total
    const tags = [];           // text labels with points, shown in the score popup (not color only)
    const hash = [];           // the same as hashtags without points, shown in the album ("#단체샷6마리")
    // group shot: 2+ animals that are each reasonably well taken
    const group = (r.all ?? []).filter((a) => (a.score ?? 0) >= Round.GROUP_MIN).length;
    const best = score >= Round.BEST_SHOT;
    let bonus = best ? Round.BEST_BONUS : 0;
    if (best) { tags.push(`★ 인생샷! +${Round.BEST_BONUS}`); hash.push('#인생샷'); }
    if (score > 0 && group >= 2) { bonus += Round.GROUP_BONUS; tags.push(`단체샷 ${group}마리 +${Round.GROUP_BONUS}`); hash.push(`#단체샷${group}마리`); }
    if (score > 0 && action) {
      const label = action === true ? '액션샷' : action.tag ?? action;
      bonus += Round.ACTION_BONUS;
      tags.push(`${label} +${Round.ACTION_BONUS}`);
      hash.push('#액션샷', ...(action.hash ?? (action === true ? [] : [label])).map((w) => '#' + w.replace(/\s+/g, '')));
    }
    const isNew = score > 0 && r.species && !this.species.has(r.species);
    if (score > 0 && r.species) this.species.add(r.species);
    // 60 s mode only: requests mode counts new species with the 도감 instead (main.js, missions.seen)
    if (isNew && this.timed) { tags.push(`새 종류 ${this.species.size}/${Round.SPECIES}`); hash.push('#새친구'); }
    const entry = { score, bonus, advice: r.advice ?? '', tags, hash, best, checks: r.checks ?? null, shot,
                    n: this.shots.length + 1, species: score > 0 ? r.species ?? null : null, name: score > 0 ? r.name ?? null : null };
    this.shots.push(entry);
    this.total += score + bonus;
    this.film--;
    if (this.film === 0) this.endIn = Round.END_DELAY;
    for (const f of this.onPhoto) f(this, entry);
    return entry;
  }
  update(dt) {
    if (!this.playing) return;
    this.time = this.timed ? Math.max(0, this.time - dt) : this.time + dt;
    if (this.endIn !== null) this.endIn -= dt;
    if ((this.timed && this.time === 0) || (this.endIn !== null && this.endIn <= 0)) this.end();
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
  static POPUP_TIME = 3800;    // ms the polaroid stays (it develops for 1.4 s once the JPEG is ready)
  static ROLL = 60;            // album: at most this many other photos on the film roll (it scrolls)
  static TILTS = [-4, 3, -2, 4, -3];   // degrees, so the pinned photos look hand-placed

  constructor(round) {
    this.round = round;
    this.$ = (id) => document.getElementById(id);
    this.popupTimer = null;
    this.album = [];           // the album's photos in order (best 3, then the roll), for the viewer
    this.viewing = -1;         // index in album shown large, -1 = viewer closed
    const v = this.$('viewer');
    v.addEventListener('click', (ev) => { if (ev.target === v) this.closePhoto(); });   // click outside the photo
    this.$('viewer-close').addEventListener('click', () => this.closePhoto());
    this.$('viewer-prev').addEventListener('click', () => this.stepPhoto(-1));
    this.$('viewer-next').addEventListener('click', () => this.stepPhoto(1));
    addEventListener('keydown', (ev) => {
      if (this.viewing < 0) return;
      if (ev.code === 'Escape') this.closePhoto();
      else if (ev.code === 'ArrowLeft') this.stepPhoto(-1);
      else if (ev.code === 'ArrowRight') this.stepPhoto(1);
      else return;
      ev.preventDefault();
    });
  }
  // HUD line: time left, film left, total (text, so it never relies on color)
  hud(missions) {
    const r = this.round;
    this.$('round').dataset.mode = r.mode;
    this.$('time').textContent = r.timed ? Math.ceil(r.time) : clockText(r.time);
    this.$('film').textContent = r.film;
    this.$('total').textContent = r.total;
    // requests done and the 도감 are on the request board (left), not in this line any more
    this.$('round').classList.toggle('low', r.playing && r.timed && r.time <= 10);
  }
  showTitle() {
    this.$('title').hidden = false;
    this.$('title').classList.add('enter');
    this.$('result').hidden = true;
    document.body.classList.add('menu');       // hide the in-round HUD behind the lobby
  }
  hideScreens() {
    this.closePhoto();
    document.body.classList.remove('menu');
    this.$('title').classList.remove('enter');
    this.$('title').hidden = true;
    this.$('result').hidden = true;
    this.$('popup').hidden = true;
  }
  // The polaroid slides in at the bottom left and develops: once the JPEG is ready, a dark film
  // layer fades away over 1.4 s while the colors come in (a slow fade from dark, never a bright flash).
  popup(entry) {
    const el = this.$('popup');
    el.replaceChildren(polaroid(entry, { advice: true }));
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;       // restart the slide and the developing
    el.classList.add('show');
    clearTimeout(this.popupTimer);
    this.popupTimer = setTimeout(() => { el.hidden = true; }, RoundView.POPUP_TIME);
  }
  // The album: the best 3 photos pinned large on a cork board, the rest of the roll below.
  showResult(newRecord, missions = null) {
    const r = this.round;
    this.$('popup').hidden = true;
    document.body.classList.add('menu');
    if (r.timed || !missions) {
      this.$('res-title').textContent = '60초 챌린지 앨범';
      this.$('res-total').textContent = `${r.total}점`;
      this.$('res-count').textContent = `${r.shots.length}장 찍음 · 찍은 종류 ${r.species.size}/${Round.SPECIES}`;
      this.$('res-record').textContent = newRecord ? '★ 새 최고 점수!' : '';
    } else {
      const all = missions.finished;
      this.$('res-title').textContent = all ? '모든 의뢰 완료!' : '사진 의뢰 앨범';
      this.$('res-total').textContent = `의뢰 ${missions.done.length} / ${missions.constructor.TOTAL}`;
      this.$('res-count').textContent = `기록 ${clockText(r.time)} · ${r.shots.length}장 찍음 · 도감 ${missions.seen.size}/${Round.SPECIES}`;
      this.$('res-record').textContent = newRecord ? '새 최고 기록!' : '';
    }
    const list = this.$('res-best');
    list.replaceChildren();
    const best = r.best(3);
    if (best.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = '앨범이 비어 있어요. 우클릭으로 뷰파인더를 열고 좌클릭으로 찍어 보세요.';
      list.append(p);
    }
    const rest = r.shots.filter((e) => !best.includes(e)).slice(-RoundView.ROLL);
    this.album = [...best, ...rest];
    best.forEach((e, i) => {
      const card = polaroid(e, { rank: i + 1, hash: true });
      card.style.setProperty('--tilt', `${RoundView.TILTS[i % RoundView.TILTS.length]}deg`);
      list.append(this.zoomable(card, i));
    });
    const roll = this.$('res-roll');
    roll.replaceChildren();
    for (const [i, e] of rest.entries()) {
      const card = polaroid(e, { small: true });
      card.style.setProperty('--tilt', `${RoundView.TILTS[(i + 1) % RoundView.TILTS.length] / 2}deg`);
      roll.append(this.zoomable(card, best.length + i));
    }
    this.$('res-roll-label').textContent = `필름 롤 · ${rest.length}장`;
    this.$('res-roll-wrap').hidden = rest.length === 0;
    this.$('res-hint').hidden = this.album.length === 0;
    this.closePhoto();
    this.$('result').hidden = false;
    this.$('result').scrollTop = 0;
  }
  // a card in the album is a button: click (or Enter / Space) opens it large
  zoomable(card, i) {
    const b = document.createElement('button');
    b.className = 'zoom';
    b.setAttribute('aria-label', `${card.querySelector('img').alt} · 크게 보기`);
    b.append(card);
    b.addEventListener('click', () => this.openPhoto(i));
    return b;
  }
  // the viewer: one photo large over the album, the arrow buttons (or keys) go to the other photos, Esc closes
  openPhoto(i) {
    const n = this.album.length;
    if (n === 0) return;
    this.viewing = ((i % n) + n) % n;
    const e = this.album[this.viewing];
    this.$('viewer-photo').replaceChildren(polaroid(e, { advice: true, big: true, hash: true }));
    this.$('viewer-count').textContent = `${this.viewing + 1} / ${n}`;
    this.$('viewer-prev').hidden = this.$('viewer-next').hidden = n < 2;
    this.$('viewer').hidden = false;
    this.$('viewer-close').focus({ preventScroll: true });
  }
  stepPhoto(d) { if (this.viewing >= 0) this.openPhoto(this.viewing + d); }
  closePhoto() {
    const was = this.viewing;
    this.viewing = -1;
    this.$('viewer').hidden = true;
    const btns = this.$('result').querySelectorAll('button.zoom');
    if (was >= 0 && btns[was]) btns[was].focus({ preventScroll: true });   // back to the photo that was open
  }
}

// One polaroid: the photo (filled in when its JPEG is ready) and a handwritten caption.
// opts: advice (one natural line, no item names), hash (album: hashtags without points instead of tags), rank (1-3: pinned in the album), small (film roll)
function polaroid(e, opts = {}) {
  const card = document.createElement('figure');
  card.className = 'polaroid' + (opts.small ? ' small' : '') + (opts.big ? ' big' : '') + (e.best ? ' best' : '');
  const photo = document.createElement('div');
  photo.className = 'photo';
  const img = document.createElement('img');
  const who = e.species ? `${SPECIES_ICON[e.species] ?? ''} ${e.name ?? ''}`.trim() : '빈 사진';
  img.alt = `${e.n}번째 사진: ${who}, ${e.score}점`;
  const film = document.createElement('div');
  film.className = 'film';            // the dark undeveloped layer
  photo.append(img, film);
  card.append(photo);
  if (opts.rank) {
    const pin = document.createElement('span');
    pin.className = 'rank';
    pin.textContent = `${opts.rank}위`;
    card.append(pin);
  }
  const cap = document.createElement('figcaption');
  const line = document.createElement('div');
  line.className = 'line';
  const name = document.createElement('span');
  name.className = 'who';
  name.textContent = who;
  const score = document.createElement('span');
  score.className = 'score';
  score.textContent = `${e.score}점${e.bonus ? ` +${e.bonus}` : ''}`;
  line.append(name, score);
  cap.append(line);
  if (opts.advice && e.advice) cap.append(div('advice', e.advice));
  if (opts.hash && e.hash?.length) {           // one span per hashtag: lines break only between tags
    const h = div('hash', '');
    h.append(...e.hash.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
    cap.append(h);
  }
  else if (e.tags.length && !opts.small) {
    const tags = document.createElement('div');
    tags.className = 'tags';
    for (const t of e.tags) tags.append(Object.assign(document.createElement('span'), { textContent: t }));
    cap.append(tags);
  }
  card.append(cap);
  img.addEventListener('load', () => card.classList.add('loaded'));   // the popup develops from here
  e.shot?.ready?.then(() => { if (e.shot.url) img.src = e.shot.url; });   // the JPEG is encoded asynchronously
  return card;
}
const div = (cls, text) => Object.assign(document.createElement('div'), { className: cls, textContent: text });

// 83.4 s -> "1:23"
export function clockText(s) {
  const t = Math.floor(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}


