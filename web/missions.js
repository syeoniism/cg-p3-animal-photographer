// Photo requests ("사진 의뢰"): the main mode, with no time limit. One request is open at a time, so the
// player always knows which animal to look for; a photo that fits it completes it and the next request
// comes in. N skips the open request to the end of the queue.
// Missions keeps the rules; MissionView draws the board (index.html #missions).
// Each request reads judgePhoto's result (judge.js): { score, species, face, coeffs, all: [...] }.

import { JUDGE } from './judge.js';
export const COMP_OK = JUDGE.COMP_OK;          // C구도 at least this counts as "on an intersection" (request + viewfinder ●)
const MIN = 20;                                // a photo needs at least this many points to count
const SELFIE_PANDA = 10;                       // the panda behind you is small in a selfie: half of MIN is enough
const findSpecies = (r, sp) => (r.all ?? []).filter((a) => a.species === sp && a.score >= MIN)
  .reduce((b, a) => (!b || a.score > b.score ? a : b), null);

// species: photograph this animal (anywhere in the frame, its own score counts)
// test(result, ctx): any other condition; ctx = { action, selfie }
// Order = a walking route from the start (about 257 m of straight lines, the first order was about
// 510 m): park (dog) -> park west (bunny) -> north garden (parrot) -> NW forest (deer) -> SW farm (pig)
// -> park east (chicks) -> east shops (cat) -> NE hill (fox) -> SE bamboo: the last request is a selfie
// with the panda. Requests that any animal can fill sit where an easy subject is close: 70 points by
// the pig that hardly moves, eye contact by the chicks, the thirds by the slow cat.
export const MISSIONS = [
  { id: 'dog', icon: '🐶', text: '강아지 사진', species: 'dog' },
  { id: 'action', icon: '🎾', text: '공 물고 오는 강아지', tip: 'F로 공을 던지고 돌아올 때 찰칵', test: (r, ctx) => ctx.action },
  { id: 'bunny', icon: '🐰', text: '토끼 사진', species: 'bunny', tip: '빨라요! 멈춘 순간을 노려요' },
  { id: 'parrot', icon: '🦜', text: '앵무새 사진', species: 'parrot' },
  { id: 'deer', icon: '🦌', text: '사슴 사진', species: 'deer', tip: '8 m 안이면 도망가요' },
  { id: 'pig', icon: '🐷', text: '돼지 사진', species: 'pig', tip: '잘 가려져요. 각도를 바꿔 봐요' },
  { id: 'best', icon: '🌟', text: '70점 넘는 사진', tip: '크게 · 교차점 · 안 가려지게 · 눈맞춤', test: (r) => r.score >= 70 },
  { id: 'chick', icon: '🐤', text: '병아리 사진', species: 'chick' },
  { id: 'group', icon: '🐣', text: '병아리 2마리 한 장에', tip: '조금 떨어져서 무리를 담아요',
    test: (r) => (r.all ?? []).filter((a) => a.species === 'chick' && a.score >= MIN).length >= 2 },
  { id: 'eye', icon: '👀', text: '눈맞춤 사진', tip: '동물이 나를 바라볼 때 찍어요', test: (r) => r.face >= 0.7 },
  { id: 'cat', icon: '🐱', text: '고양이 사진', species: 'cat', tip: '동쪽·서쪽 상점가에 살아요' },
  { id: 'thirds', icon: '📐', text: '교차점 구도 사진', tip: '뷰파인더의 ◎ 4곳 중 하나에 동물 가운데(+)를 맞춰요. ◎가 ●로 바뀌면 찰칵!',
    test: (r) => (r.coeffs?.comp ?? 0) >= COMP_OK },
  { id: 'fox', icon: '🦊', text: '여우 사진', species: 'fox', tip: '6 m 안이면 도망가요. 멀리서 줌!' },
  { id: 'selfie', icon: '🤳', text: '판다랑 셀카', tip: '뷰파인더에서 C 로 셀카 모드! 판다가 내 뒤에 보이게 서서 찰칵',
    test: (r, ctx) => ctx.selfie && (r.all ?? []).some((a) => a.species === 'panda' && a.score >= SELFIE_PANDA) },
];

export const SPECIES_ICON = { dog: '🐶', chick: '🐤', bunny: '🐰', cat: '🐱', parrot: '🦜', pig: '🐷', fox: '🦊', deer: '🦌', panda: '🐼' };
const SPECIES_NAME = { dog: '강아지', chick: '병아리', bunny: '토끼', cat: '고양이', parrot: '앵무새', pig: '돼지', fox: '여우', deer: '사슴', panda: '판다' };

export class Missions {
  static ACTIVE = 1;           // requests open at the same time
  static TOTAL = MISSIONS.length;

  constructor() {
    this.onChange = [];        // observers: f(missions, completed[])
    this.reset();
  }
  reset() {
    this.queue = [...MISSIONS];
    this.active = this.queue.splice(0, Missions.ACTIVE);
    this.done = [];            // { mission, score }
    this.seen = new Set();     // species photographed at least once (도감)
  }
  get finished() { return this.active.length === 0; }
  get left() { return this.active.length + this.queue.length; }

  // skip: the open request goes to the end of the queue (nothing happens when it is the last one)
  skip() {
    if (this.queue.length === 0 || this.active.length === 0) return false;
    this.queue.push(this.active.shift());
    this.active.push(this.queue.shift());
    return true;
  }

  // a photo was taken: returns the requests it completed ({ mission, score })
  check(r, ctx = {}) {
    for (const a of r.all ?? []) if (a.score >= MIN) this.seen.add(a.species);
    const completed = [];
    for (const m of this.active) {
      let score = null;
      if (m.species) score = findSpecies(r, m.species)?.score ?? null;
      else if (r.score >= MIN && m.test(r, ctx)) score = r.score;
      if (score === null) continue;
      const c = { mission: m, score };
      completed.push(c);
      if (m.id === 'selfie') this.seen.add('panda');   // a small panda in a selfie still fills the 도감
      this.done.push(c);
    }
    if (completed.length) {
      this.active = this.active.filter((m) => !completed.some((c) => c.mission === m));
      while (this.active.length < Missions.ACTIVE && this.queue.length) this.active.push(this.queue.shift());
      for (const f of this.onChange) f(this, completed);
    }
    return completed;
  }
}

// the species a request points at (compass, compass bar): its own species, or the animal its photo needs
export const targetSpecies = (m) => m?.species ?? ({ action: 'dog', group: 'chick', selfie: 'panda' })[m?.id] ?? null;

export class MissionView {
  static HINT_EVERY = 0.25;   // s between hint updates
  static STAMP_TIME = 1600;   // ms a completed card stays stamped before the next request slides in

  constructor(missions, el, dexEl) {
    this.m = missions;
    this.el = el;
    this.dexEl = dexEl;
    this.hintT = 0;
    this.stamped = [];        // completed cards still on screen
    missions.onChange.push((m, completed) => this.stamp(completed));
  }
  render() {
    this.el.replaceChildren();
    const cards = [...this.stamped.map((c) => ({ m: c.mission, done: c })), ...this.m.active.map((m) => ({ m }))];
    for (const { m, done } of cards) {
      const li = document.createElement('li');
      li.className = 'card' + (done ? ' done' : '');
      li.dataset.id = m.id;
      li.innerHTML = '<span class="ic"></span><div><b></b><small class="hint"></small></div><span class="stamp"></span>';
      li.querySelector('.ic').textContent = m.icon;
      li.querySelector('b').textContent = m.text;
      li.querySelector('.hint').textContent = m.tip ?? '';
      if (done) li.querySelector('.stamp').textContent = '완료';
      this.el.append(li);
    }
    if (cards.length === 0) {
      const li = document.createElement('li');
      li.className = 'card all';
      li.textContent = '모든 의뢰 완료!';
      this.el.append(li);
    }
    const info = document.getElementById('mqueue');
    if (info) info.textContent = this.m.left > 1 ? `남은 의뢰 ${this.m.left}개 · N 키로 다른 의뢰로 건너뛰기` : '';
    this.renderDex();
  }
  renderDex() {
    this.dexEl.replaceChildren();
    for (const [sp, icon] of Object.entries(SPECIES_ICON)) {
      const s = document.createElement('span');
      const seen = this.m.seen.has(sp);
      s.className = seen ? 'seen' : '';
      s.textContent = seen ? icon : '?';            // not color only: unseen slots show "?"
      s.title = seen ? SPECIES_NAME[sp] : '아직 못 찍은 동물';
      this.dexEl.append(s);
    }
  }
  stamp(completed) {
    this.stamped.push(...completed);
    this.render();
    setTimeout(() => {
      this.stamped = this.stamped.filter((c) => !completed.includes(c));
      this.render();
    }, MissionView.STAMP_TIME);
  }
  // hints: the request's tip (no direction or distance), or away(sp)'s text while it is away (panda)
  update(dt, player, animals, away) {
    this.hintT -= dt;
    if (this.hintT > 0) return;
    this.hintT = MissionView.HINT_EVERY;
    for (const li of this.el.querySelectorAll('.card:not(.done)')) {
      const m = this.m.active.find((x) => x.id === li.dataset.id);
      const sp = targetSpecies(m);
      if (!sp) continue;
      const hint = li.querySelector('.hint');
      const text = away(sp) || (m.tip ?? '');
      if (hint.textContent !== text) hint.textContent = text;
    }
  }
}
