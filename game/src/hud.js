// All the words and panels around the game: the title screen, the run HUD
// (crystals, score, clock, hotbar, amber warning, reticle progress), the pause
// card and the two ways a run ends.

const CRYSTAL_TOTAL = 6;

export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      title: $('title'),
      pause: $('pause'),
      end: $('end'),
      loading: $('loading'),
      pips: $('pips'),
      crystalCount: $('crystal-count'),
      score: $('score'),
      clock: $('clock'),
      mineArc: $('mine-arc'),
      reticleMode: $('reticle-mode'),
      danger: $('danger'),
      dangerText: $('danger-text'),
      vignette: $('vignette'),
      hotbar: $('hotbar'),
      toasts: $('toasts'),
      bestLine: $('best-line'),
      endKicker: $('end-kicker'),
      endTitle: $('end-title'),
      endSub: $('end-sub'),
      endCrystals: $('end-crystals'),
      endBlocks: $('end-blocks'),
      endTime: $('end-time'),
      endScore: $('end-score'),
      endBest: $('end-best'),
    };

    this.pips = [];
    for (let i = 0; i < CRYSTAL_TOTAL; i++) {
      const pip = document.createElement('i');
      this.el.pips.appendChild(pip);
      this.pips.push(pip);
    }

    this.slots = [...this.el.hotbar.querySelectorAll('.slot')];
    this.slotCounts = this.slots.map((slot) => slot.querySelector('.slot-count'));
    this.cache = {};
    this.toastTimers = new Set();
  }

  setMode(mode) {
    this.mode = mode;
    this.el.hud.classList.toggle('hidden', mode !== 'play');
    this.el.title.classList.toggle('hidden', mode !== 'title');
    this.el.pause.classList.toggle('hidden', mode !== 'pause');
    this.el.end.classList.toggle('hidden', mode !== 'end');
    this.el.loading.classList.add('hidden');
    if (mode !== 'play') this.setMineProgress(0);
  }

  ready() {
    this.el.loading.classList.add('hidden');
  }

  setSelected(index) {
    this.slots.forEach((slot, i) => slot.classList.toggle('selected', i === index));
  }

  setInventory(inventory, selected) {
    this.slots.forEach((slot, i) => {
      const key = [1, 2, 3, 4][i];
      const count = inventory[key] ?? 0;
      slot.classList.toggle('empty', count === 0);
      if (this.cache[`count${i}`] !== count) {
        this.slotCounts[i].textContent = count;
        this.cache[`count${i}`] = count;
      }
    });
    this.setSelected(selected);
  }

  update(state) {
    if (this.cache.crystals !== state.crystals) {
      this.el.crystalCount.textContent = `${state.crystals} / ${CRYSTAL_TOTAL}`;
      this.pips.forEach((pip, i) => pip.classList.toggle('taken', i < state.crystals));
      this.cache.crystals = state.crystals;
    }
    if (this.cache.score !== state.score) {
      this.el.score.textContent = Math.round(state.score).toLocaleString('en-US');
      this.cache.score = state.score;
    }
    const clock = formatClock(state.time);
    if (this.cache.clock !== clock) {
      this.el.clock.textContent = clock;
      this.el.clock.classList.toggle('low', state.time < 60);
      this.cache.clock = clock;
    }
    this.setMineProgress(state.mineProgress);

    const aim = state.aimLoose ? 'Loose — will fall' : state.aimName ?? '';
    if (this.cache.reticle !== aim) {
      this.el.reticleMode.textContent = aim;
      this.cache.reticle = aim;
    }

    const danger = state.danger;
    const showDanger = state.looseCount > 0 && danger.distance < 12;
    if (this.cache.danger !== showDanger) {
      this.el.danger.classList.toggle('hidden', !showDanger);
      this.el.vignette.classList.toggle('danger', showDanger);
      this.cache.danger = showDanger;
    }
    if (showDanger) {
      const text = `${state.looseCount} loose · ${danger.remaining.toFixed(1)}s`;
      if (this.cache.dangerText !== text) {
        this.el.dangerText.textContent = text;
        this.cache.dangerText = text;
      }
    }
  }

  setMineProgress(progress) {
    const value = Math.max(0, Math.min(1, progress));
    const key = Math.round(value * 60) / 60;
    if (this.cache.mine === key) return;
    this.cache.mine = key;
    this.el.mineArc.style.strokeDashoffset = String(81.7 * (1 - value));
    this.el.mineArc.style.opacity = value > 0.001 ? '1' : '0';
  }

  toast(text, kind = '') {
    const toast = document.createElement('div');
    toast.className = `toast ${kind}`.trim();
    toast.textContent = text;
    this.el.toasts.appendChild(toast);
    const timer = setTimeout(() => {
      toast.classList.add('out');
      setTimeout(() => toast.remove(), 340);
      this.toastTimers.delete(timer);
    }, 2400);
    this.toastTimers.add(timer);
  }

  clearToasts() {
    for (const timer of this.toastTimers) clearTimeout(timer);
    this.toastTimers.clear();
    this.el.toasts.replaceChildren();
  }

  setBest(best) {
    this.el.bestLine.textContent = best > 0 ? `Best run — ${best.toLocaleString('en-US')}` : 'Best run — no score yet';
  }

  showEnd({ win, reason, crystals, blocks, timeLeft, score, best }) {
    this.el.end.classList.remove('hidden', 'win', 'lost');
    this.el.end.classList.add(win ? 'win' : 'lost');
    const copy = {
      win: {
        kicker: 'All six recovered',
        title: 'Keeper of the isles',
        sub: 'You read the sky, spent your bridges well, and came back with every crystal.',
      },
      void: {
        kicker: 'The sky took you',
        title: 'Fallen',
        sub: 'You stepped onto stone that had already let go, and the void was patient.',
      },
      skyfall: {
        kicker: 'The last minute ran out',
        title: 'Skyfall',
        sub: 'The isles broke apart under their own weight while a bridge was still ticking.',
      },
      abandon: {
        kicker: 'You left the isles',
        title: 'Departed',
        sub: 'The crystals stay out there, still turning in the light.',
      },
    }[win ? 'win' : reason] ?? {
      kicker: 'Run over',
      title: 'Fallen',
      sub: 'The sky keeps what it catches.',
    };
    this.el.endKicker.textContent = copy.kicker;
    this.el.endTitle.textContent = copy.title;
    this.el.endTitle.className = win ? 'win' : 'lost';
    this.el.endSub.textContent = copy.sub;
    this.el.endCrystals.textContent = `${crystals} / ${CRYSTAL_TOTAL}`;
    this.el.endBlocks.textContent = String(blocks);
    this.el.endTime.textContent = formatClock(timeLeft);
    this.el.endScore.textContent = Math.round(score).toLocaleString('en-US');
    this.el.endBest.textContent = Math.round(best).toLocaleString('en-US');
    this.setMode('end');
  }
}

export function formatClock(seconds) {
  const clamped = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(clamped / 60);
  const rest = clamped % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}
