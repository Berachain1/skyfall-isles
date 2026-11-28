// The thin layer of DOM over the world: shard count, score, loose-rock warning,
// the block belt and the screens on either side of a run.
import { BLOCKS } from './blocks.js';
import { CRYSTAL_TOTAL } from './world.js';

const SCREENS = ['title', 'pause', 'lose', 'win'];
const MAX_TOASTS = 4;

export class Hud {
  constructor(placeables, worldSeed) {
    this.root = document.getElementById('hud');
    this.pips = Array.from(document.querySelectorAll('#crystal-pips .pip'));
    this.crystalCount = document.getElementById('crystal-count');
    this.score = document.getElementById('score');
    this.clock = document.getElementById('clock');
    this.looseChip = document.getElementById('loose-chip');
    this.looseCount = document.getElementById('loose-count');
    this.toasts = document.getElementById('toasts');
    this.hint = document.getElementById('hint');
    this.hotbar = document.getElementById('hotbar');
    this.seedLabel = document.getElementById('seed-label');
    if (this.seedLabel) this.seedLabel.textContent = String(worldSeed);
    // Every element that quotes the stored best score, on the title screen and
    // both end screens.
    this.bestLabels = Array.from(document.querySelectorAll('[data-best]'));
    this.lastScore = 0;
    this.pulseTimer = 0;

    this.slots = [];
    placeables.forEach((id, index) => {
      const def = BLOCKS[id];
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.innerHTML = `
        <span class="key">${index + 1}</span>
        <span class="chip" style="--chip:${def.tone}"></span>
        <span class="name">${def.name}</span>`;
      this.hotbar.appendChild(slot);
      this.slots.push(slot);
    });

    this.screens = {};
    for (const name of SCREENS) {
      this.screens[name] = document.getElementById(`${name}-screen`);
    }
  }

  setCrystals(count, total = CRYSTAL_TOTAL) {
    this.pips.forEach((pip, index) => pip.classList.toggle('lit', index < count));
    this.crystalCount.textContent = `${count} / ${total}`;
  }

  setScore(value) {
    const shown = Math.floor(value);
    if (shown !== this.lastScore) {
      // A single short flash, so a shard or a placed block registers without
      // the number ever becoming a distraction.
      this.score.classList.remove('pulse');
      void this.score.offsetWidth;
      this.score.classList.add('pulse');
      this.lastScore = shown;
    }
    this.score.textContent = String(shown).padStart(4, '0');
  }

  setBest(value) {
    const text = value > 0 ? String(Math.floor(value)) : '—';
    for (const el of this.bestLabels) el.textContent = text;
  }

  setClock(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    this.clock.textContent = `${minutes}:${String(rest).padStart(2, '0')}`;
  }

  // `urgency` comes from the crumble rule: the chip starts to hammer once a
  // loose block has less than a second left, however few blocks are loose.
  setLoose(count, urgency = 0) {
    this.looseChip.classList.toggle('active', count > 0);
    this.looseChip.classList.toggle('urgent', urgency > 0.55 || count > 12);
    this.looseCount.textContent = String(count);
  }

  setSelected(index) {
    this.slots.forEach((slot, i) => slot.classList.toggle('selected', i === index));
  }

  setHint(text) {
    if (!text) {
      this.hint.classList.remove('visible');
      return;
    }
    this.hint.textContent = text;
    this.hint.classList.add('visible');
  }

  toast(text, tone = '') {
    // Old messages go first: four is as much as the middle of the screen can
    // hold before it starts hiding the bridge you are walking on.
    while (this.toasts.children.length >= MAX_TOASTS) this.toasts.firstChild.remove();
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    requestAnimationFrame(() => el.classList.add('shown'));
    setTimeout(() => {
      el.classList.remove('shown');
      setTimeout(() => el.remove(), 400);
    }, 2400);
  }

  showScreen(name) {
    for (const key of SCREENS) {
      const el = this.screens[key];
      if (!el) continue;
      el.classList.toggle('visible', key === name);
    }
  }

  setStats(prefix, score, crystals, time) {
    const scoreEl = document.getElementById(`${prefix}-score`);
    const crystalsEl = document.getElementById(`${prefix}-crystals`);
    const timeEl = document.getElementById(`${prefix}-time`);
    if (scoreEl) scoreEl.textContent = String(Math.floor(score));
    if (crystalsEl) crystalsEl.textContent = `${crystals} / ${CRYSTAL_TOTAL}`;
    if (timeEl) {
      const total = Math.max(0, Math.floor(time));
      timeEl.textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    }
  }

  toggleHud(visible) {
    this.root.classList.toggle('dimmed', !visible);
  }
}
