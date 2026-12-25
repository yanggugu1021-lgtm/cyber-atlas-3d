import { fromMonthIndex, monthIndex } from '../data/cyberAttacks.js';

/**
 * Chronological month-by-month simulation engine spanning 2000.01 (0) -> 2026.12 (323).
 * Supports variable playback speeds (0.5x..16x) and optional Auto-Slow on severity-5 events.
 */
export class TimelineEngine {
  constructor(attacks, callbacks = {}) {
    this.attacks = attacks;
    this.callbacks = callbacks;

    this.minMonth = 0;   // 2000-01
    this.maxMonth = 323; // 2026-12

    this.currentMonthFloat = 0; // Start at 2000.01
    this.lastIntegerMonth = -1;

    this.playing = true;
    this.speed = 1.0; // Base speed multiplier
    this.autoSlow = true;
    this.baseMonthsPerSec = 0.92; // 1x = ~1.08s per month

    // Smooth auto-slow envelope when catastrophic (severity 5) event fires at high speed
    this.slowTimer = 0;
    this.currentEffectiveSpeed = this.speed;

    this.activeCategories = new Set(['cyberwar', 'ransomware', 'supply_chain', 'ddos', 'breach']);
    this.triggeredIds = new Set();

    // Index attacks by integer monthIndex for O(1) monthly dispatch
    this.byMonth = new Map();
    for (const a of attacks) {
      const m = monthIndex(a.year, a.month);
      if (!this.byMonth.has(m)) this.byMonth.set(m, []);
      this.byMonth.get(m).push(a);
    }
  }

  setPlaying(flag) {
    this.playing = Boolean(flag);
    this._emitState();
  }

  togglePlay() {
    if (this.currentMonthFloat >= this.maxMonth && !this.playing) {
      this.seekToMonth(0, { triggerCurrent: true });
      this.playing = true;
      this._emitState();
      return;
    }
    this.playing = !this.playing;
    this._emitState();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.slowTimer = 0;
    this._emitState();
  }

  setAutoSlow(enabled) {
    this.autoSlow = Boolean(enabled);
    if (!this.autoSlow) this.slowTimer = 0;
    this._emitState();
  }

  toggleCategory(categoryId) {
    if (this.activeCategories.has(categoryId)) {
      if (this.activeCategories.size > 1) {
        this.activeCategories.delete(categoryId);
      }
    } else {
      this.activeCategories.add(categoryId);
    }
    if (this.callbacks.onFilterChange) {
      this.callbacks.onFilterChange(this.activeCategories, Math.floor(this.currentMonthFloat));
    }
  }

  /**
   * Jumps directly to a target month index (0..323).
   */
  seekToMonth(targetMonth, options = {}) {
    const clamped = Math.max(this.minMonth, Math.min(this.maxMonth, targetMonth));
    this.currentMonthFloat = clamped;
    const intMonth = Math.floor(clamped);
    this.lastIntegerMonth = intMonth;
    this.slowTimer = 0;

    // Rebuild triggered set cleanly for all months strictly before current
    this.triggeredIds.clear();
    for (const a of this.attacks) {
      const m = monthIndex(a.year, a.month);
      if (m < intMonth) {
        this.triggeredIds.add(a.id);
      }
    }

    if (this.callbacks.onSeek) {
      this.callbacks.onSeek(intMonth, fromMonthIndex(intMonth));
    }

    if (options.triggerCurrent !== false) {
      this._dispatchMonth(intMonth, { isDirectSeek: true });
    }
    this._emitMonth(intMonth);
  }

  _dispatchMonth(intMonth, options = {}) {
    const events = this.byMonth.get(intMonth);
    if (!events || !events.length) return;

    const matching = events.filter((a) => this.activeCategories.has(a.category));
    if (!matching.length) return;

    let hasMajor = false;
    for (const attack of matching) {
      if (this.triggeredIds.has(attack.id) && !options.isDirectSeek) continue;
      this.triggeredIds.add(attack.id);
      if (attack.severity >= 5) hasMajor = true;

      if (this.callbacks.onAttackTriggered) {
        this.callbacks.onAttackTriggered(attack, options);
      }
    }

    // Engage smooth Auto-Slow if a historic severity-5 incident strikes during fast playback
    if (hasMajor && this.autoSlow && this.speed > 1.5 && !options.isDirectSeek) {
      this.slowTimer = 2.6;
    }
  }

  getFilteredOccurredCount(intMonth = Math.floor(this.currentMonthFloat)) {
    let count = 0;
    for (const a of this.attacks) {
      const m = monthIndex(a.year, a.month);
      if (m <= intMonth && this.activeCategories.has(a.category)) {
        count++;
      }
    }
    return count;
  }

  _emitMonth(intMonth) {
    if (this.callbacks.onMonthChange) {
      const { year, month } = fromMonthIndex(intMonth);
      this.callbacks.onMonthChange({
        monthIndex: intMonth,
        monthFloat: this.currentMonthFloat,
        year,
        month,
        isSlowed: this.slowTimer > 0,
      });
    }
  }

  _emitState() {
    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange({
        playing: this.playing,
        speed: this.speed,
        autoSlow: this.autoSlow,
      });
    }
  }

  update(dt) {
    if (!this.playing) return;

    let targetSpeed = this.speed;
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      targetSpeed = Math.min(this.speed, 0.55);
    }

    this.currentEffectiveSpeed +=
      (targetSpeed - this.currentEffectiveSpeed) * (1 - Math.exp(-5.0 * dt));

    this.currentMonthFloat += dt * this.baseMonthsPerSec * this.currentEffectiveSpeed;

    if (this.currentMonthFloat >= this.maxMonth + 0.99) {
      this.currentMonthFloat = this.maxMonth;
      this.playing = false;
      this._emitMonth(this.maxMonth);
      this._emitState();
      return;
    }

    const intMonth = Math.floor(this.currentMonthFloat);
    if (intMonth > this.lastIntegerMonth) {
      // Step through every crossed month so high speeds (8x/16x) never skip incidents
      for (let m = this.lastIntegerMonth + 1; m <= intMonth; m++) {
        this._dispatchMonth(m, { isDirectSeek: false });
      }
      this.lastIntegerMonth = intMonth;
    }

    this._emitMonth(intMonth);
  }
}
