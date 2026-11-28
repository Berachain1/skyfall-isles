// Keyboard, mouse and pointer lock. The game asks this object what is held down
// and gets callbacks when the player looks, mines, builds, pauses or restarts.

export class Input {
  constructor(canvas, handlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.keys = new Set();
    this.jumpQueued = false;
    this.locked = false;
    this.enabled = false;

    window.addEventListener('keydown', (event) => {
      if (event.repeat) {
        if (['Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(event.code)) event.preventDefault();
        return;
      }
      this.keys.add(event.code);
      if (event.code === 'Space') {
        this.jumpQueued = true;
        if (this.locked) event.preventDefault();
      }
      if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(event.code)) {
        this.handlers.onSelect?.(Number(event.code.slice(5)) - 1);
      }
      if (event.code === 'Escape') this.handlers.onPause?.();
      if (event.code === 'KeyM') this.handlers.onMute?.();
      if (event.code === 'KeyR') this.handlers.onRestart?.();
      if (event.code === 'Tab') event.preventDefault();
    });

    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
    });

    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      const wasLocked = this.locked;
      this.locked = locked;
      if (wasLocked && !locked && this.enabled) this.handlers.onLockLost?.();
    });

    document.addEventListener('mousemove', (event) => {
      if (!this.locked) return;
      this.handlers.onLook?.(event.movementX, event.movementY);
    });

    this.canvas.addEventListener('mousedown', (event) => {
      if (!this.enabled) return;
      if (!this.locked) {
        this.requestLock();
        return;
      }
      if (event.button === 0) this.handlers.onMineStart?.();
      if (event.button === 2) this.handlers.onPlaceStart?.();
    });

    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.handlers.onMineEnd?.();
      if (event.button === 2) this.handlers.onPlaceEnd?.();
    });

    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (event) => {
        if (!this.enabled) return;
        event.preventDefault();
        this.handlers.onCycle?.(event.deltaY > 0 ? 1 : -1);
      },
      { passive: false },
    );
  }

  requestLock() {
    if (this.locked) return;
    const result = this.canvas.requestPointerLock?.();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  }

  releaseLock() {
    if (this.locked) document.exitPointerLock?.();
  }

  get move() {
    return {
      forward: this.keys.has('KeyW') || this.keys.has('ArrowUp'),
      back: this.keys.has('KeyS') || this.keys.has('ArrowDown'),
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft'),
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight'),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      jump: false,
    };
  }

  takeJump() {
    const jump = this.jumpQueued;
    this.jumpQueued = false;
    return jump;
  }
}
