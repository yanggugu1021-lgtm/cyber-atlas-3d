import {
  ATTRIBUTION_LABELS,
  CAMERA_PRESETS,
  CATEGORIES,
  fromMonthIndex,
  getEraForYear,
  monthIndex,
} from '../data/cyberAttacks.js';

/**
 * Manages the minimal editorial floating HUD, precision 2000-2026 scrubber,
 * contextual briefing card, searchable archive drawer, and 3D-projected city callouts.
 */
export class HUDController {
  constructor(attacks, handlers) {
    this.attacks = attacks;
    this.handlers = handlers;

    this.selectedAttack = null;
    this.calloutElements = new Map();
    this.isScrubbing = false;

    this._cacheElements();
    this._renderStaticControls();
    this._bindEvents();
  }

  _cacheElements() {
    this.elYear = document.getElementById('hud-year');
    this.elMonth = document.getElementById('hud-month');
    this.elEra = document.getElementById('hud-era');
    this.elCount = document.getElementById('hud-count');

    this.camButtons = Array.from(document.querySelectorAll('.seg-btn[data-mode]'));

    this.btnRegions = document.getElementById('btn-regions');
    this.popoverRegions = document.getElementById('popover-regions');
    this.regionList = document.getElementById('region-list');

    this.btnFilter = document.getElementById('btn-filter');
    this.popoverFilter = document.getElementById('popover-filter');
    this.filterList = document.getElementById('filter-list');

    this.btnArchive = document.getElementById('btn-archive');
    this.archiveDrawer = document.getElementById('archive-drawer');
    this.btnCloseArchive = document.getElementById('btn-close-archive');
    this.archiveSearch = document.getElementById('archive-search');
    this.archiveList = document.getElementById('archive-list');

    this.btnSound = document.getElementById('btn-sound');
    this.iconSoundOff = document.getElementById('icon-sound-off');
    this.iconSoundOn = document.getElementById('icon-sound-on');

    // Briefing card
    this.briefingCard = document.getElementById('briefing-card');
    this.briefingDot = document.getElementById('briefing-dot');
    this.briefingCategory = document.getElementById('briefing-category');
    this.briefingDate = document.getElementById('briefing-date');
    this.briefingTitle = document.getElementById('briefing-title');
    this.briefingOrigin = document.getElementById('briefing-origin');
    this.briefingTargets = document.getElementById('briefing-targets');
    this.briefingAttr = document.getElementById('briefing-attr');
    this.briefingActor = document.getElementById('briefing-actor');
    this.briefingImpact = document.getElementById('briefing-impact');
    this.briefingSummary = document.getElementById('briefing-summary');
    this.btnCloseBriefing = document.getElementById('btn-close-briefing');
    this.btnReplayChase = document.getElementById('btn-replay-chase');
    this.btnFocusEvent = document.getElementById('btn-focus-event');

    // Timeline dock
    this.btnPlayPause = document.getElementById('btn-play-pause');
    this.iconPlay = document.getElementById('icon-play');
    this.iconPause = document.getElementById('icon-pause');
    this.btnPrevEvent = document.getElementById('btn-prev-event');
    this.btnNextEvent = document.getElementById('btn-next-event');
    this.speedButtons = Array.from(document.querySelectorAll('.speed-btn[data-speed]'));
    this.btnAutoSlow = document.getElementById('btn-autoslow');
    this.dockLegend = document.getElementById('dock-legend');

    this.scrubberTrack = document.getElementById('scrubber-track');
    this.scrubberTicks = document.getElementById('scrubber-ticks');
    this.scrubberFill = document.getElementById('scrubber-fill');
    this.scrubberHead = document.getElementById('scrubber-head');
    this.scrubberTooltip = document.getElementById('scrubber-tooltip');

    this.calloutLayer = document.getElementById('callout-layer');
    this.beaconTooltip = document.getElementById('beacon-tooltip');
    this.orbitHint = document.getElementById('orbit-hint');
  }

  _renderStaticControls() {
    // 1. Region presets
    this.regionList.innerHTML = '';
    for (const preset of CAMERA_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'popover-item';
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        this.handlers.onRegionSelect(preset);
        this._closePopovers();
      });
      this.regionList.appendChild(btn);
    }

    // 2. Category filter list & inline legend
    this.filterItems = new Map();
    this.legendItems = new Map();
    this.filterList.innerHTML = '';
    this.dockLegend.innerHTML = '';

    for (const cat of Object.values(CATEGORIES)) {
      // Popover item
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'popover-item';
      btn.dataset.category = cat.id;
      btn.innerHTML = `
        <span class="popover-item-left">
          <span class="cat-dot" style="background:${cat.color}"></span>
          <span>${cat.label}</span>
        </span>
        <span class="popover-check">&check;</span>
      `;
      btn.addEventListener('click', () => this.handlers.onToggleCategory(cat.id));
      this.filterList.appendChild(btn);
      this.filterItems.set(cat.id, btn);

      // Compact inline legend toggle
      const leg = document.createElement('button');
      leg.type = 'button';
      leg.className = 'legend-item';
      leg.dataset.category = cat.id;
      leg.innerHTML = `
        <span class="legend-dot" style="background:${cat.color}"></span>
        <span>${cat.shortLabel}</span>
      `;
      leg.addEventListener('click', () => this.handlers.onToggleCategory(cat.id));
      this.dockLegend.appendChild(leg);
      this.legendItems.set(cat.id, leg);
    }

    // 3. Precision histogram ticks along the 2000-2026 scrubber
    this.tickElements = [];
    this.scrubberTicks.innerHTML = '';
    for (const attack of this.attacks) {
      const m = monthIndex(attack.year, attack.month);
      const pct = (m / 323) * 100;
      const cat = CATEGORIES[attack.category] || CATEGORIES.cyberwar;
      const tick = document.createElement('div');
      tick.className = 'scrubber-tick';
      tick.dataset.category = attack.category;
      tick.style.left = `${pct}%`;
      tick.style.height = `${Math.round(5 + (attack.severity || 3) * 3)}px`;
      tick.style.background = cat.color;
      this.scrubberTicks.appendChild(tick);
      this.tickElements.push(tick);
    }

    // 4. Archive drawer list
    this.renderArchiveList('');
  }

  _bindEvents() {
    // Camera mode segmented control
    for (const btn of this.camButtons) {
      btn.addEventListener('click', () => {
        this.handlers.onCameraModeSelect(btn.dataset.mode);
      });
    }

    // Popovers
    this.btnRegions.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.popoverRegions.classList.contains('hidden');
      this._closePopovers();
      if (willOpen) {
        this.popoverRegions.classList.remove('hidden');
        this.btnRegions.classList.add('active');
        this.btnRegions.setAttribute('aria-expanded', 'true');
      }
    });

    this.btnFilter.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.popoverFilter.classList.contains('hidden');
      this._closePopovers();
      if (willOpen) {
        this.popoverFilter.classList.remove('hidden');
        this.btnFilter.classList.add('active');
        this.btnFilter.setAttribute('aria-expanded', 'true');
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.popover-anchor')) {
        this._closePopovers();
      }
    });

    // Archive drawer
    this.btnArchive.addEventListener('click', () => this.toggleArchiveDrawer());
    this.btnCloseArchive.addEventListener('click', () => this.setArchiveDrawer(false));
    this.archiveSearch.addEventListener('input', (e) => {
      this.renderArchiveList(e.target.value);
    });

    // Sound toggle
    this.btnSound.addEventListener('click', () => {
      const enabled = this.handlers.onToggleSound();
      this.setSoundState(enabled);
    });

    // Briefing card buttons
    this.btnCloseBriefing.addEventListener('click', () => {
      this.briefingCard.classList.add('hidden');
    });

    this.btnReplayChase.addEventListener('click', () => {
      if (this.selectedAttack) {
        this.handlers.onReplayAttack(this.selectedAttack, { chase: true });
      }
    });

    this.btnFocusEvent.addEventListener('click', () => {
      if (this.selectedAttack) {
        this.handlers.onFocusAttack(this.selectedAttack);
      }
    });

    // Timeline playback controls
    this.btnPlayPause.addEventListener('click', () => this.handlers.onTogglePlay());
    this.btnPrevEvent.addEventListener('click', () => this.handlers.onStepEvent(-1));
    this.btnNextEvent.addEventListener('click', () => this.handlers.onStepEvent(1));

    for (const btn of this.speedButtons) {
      btn.addEventListener('click', () => {
        this.handlers.onSetSpeed(Number(btn.dataset.speed));
      });
    }

    this.btnAutoSlow.addEventListener('click', () => {
      this.handlers.onToggleAutoSlow();
    });

    // Precision Scrubber Pointer Drag & Hover Preview
    const computeMonthFromPointer = (clientX) => {
      const rect = this.scrubberTrack.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return { ratio, monthIdx: Math.round(ratio * 323) };
    };

    const showHoverPreview = (clientX) => {
      const { ratio, monthIdx } = computeMonthFromPointer(clientX);
      const { year, month } = fromMonthIndex(monthIdx);
      const mm = String(month).padStart(2, '0');
      const nearby = this.attacks.find((a) => Math.abs(monthIndex(a.year, a.month) - monthIdx) <= 1);
      this.scrubberTooltip.textContent = nearby
        ? `${year}.${mm} · ${nearby.title}`
        : `${year}.${mm}`;
      this.scrubberTooltip.style.left = `${Math.max(8, Math.min(92, ratio * 100))}%`;
      this.scrubberTooltip.classList.remove('hidden');
    };

    this.scrubberTrack.addEventListener('pointerdown', (e) => {
      this.isScrubbing = true;
      this.scrubberTrack.setPointerCapture(e.pointerId);
      const { monthIdx } = computeMonthFromPointer(e.clientX);
      this.handlers.onSeekMonth(monthIdx);
      showHoverPreview(e.clientX);
    });

    this.scrubberTrack.addEventListener('pointermove', (e) => {
      showHoverPreview(e.clientX);
      if (this.isScrubbing) {
        const { monthIdx } = computeMonthFromPointer(e.clientX);
        this.handlers.onSeekMonth(monthIdx);
      }
    });

    this.scrubberTrack.addEventListener('pointerup', (e) => {
      if (this.isScrubbing) {
        this.isScrubbing = false;
        this.scrubberTrack.releasePointerCapture(e.pointerId);
      }
    });

    this.scrubberTrack.addEventListener('pointerleave', () => {
      if (!this.isScrubbing) {
        this.scrubberTooltip.classList.add('hidden');
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (document.activeElement === this.archiveSearch) {
        if (e.key === 'Escape') this.setArchiveDrawer(false);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.handlers.onTogglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.handlers.onStepEvent(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.handlers.onStepEvent(-1);
      } else if (e.key === '1') {
        this.handlers.onCameraModeSelect('auto');
      } else if (e.key === '2') {
        this.handlers.onCameraModeSelect('free');
      } else if (e.key === '3') {
        this.handlers.onCameraModeSelect('chase');
      } else if (e.key.toLowerCase() === 'm') {
        const enabled = this.handlers.onToggleSound();
        this.setSoundState(enabled);
      } else if (e.key === 'Escape') {
        this._closePopovers();
        this.setArchiveDrawer(false);
      }
    });

    // Fade interaction hint quietly after user touches the globe
    const dismissHint = () => {
      if (this.orbitHint) this.orbitHint.classList.add('fade-out');
      window.removeEventListener('pointerdown', dismissHint);
    };
    window.addEventListener('pointerdown', dismissHint, { passive: true });
    setTimeout(() => {
      if (this.orbitHint) this.orbitHint.classList.add('fade-out');
    }, 9000);
  }

  _closePopovers() {
    this.popoverRegions.classList.add('hidden');
    this.popoverFilter.classList.add('hidden');
    this.btnRegions.classList.remove('active');
    this.btnFilter.classList.remove('active');
    this.btnRegions.setAttribute('aria-expanded', 'false');
    this.btnFilter.setAttribute('aria-expanded', 'false');
  }

  toggleArchiveDrawer() {
    const isOpen = this.archiveDrawer.classList.contains('open');
    this.setArchiveDrawer(!isOpen);
  }

  setArchiveDrawer(open) {
    this.archiveDrawer.classList.toggle('open', open);
    this.archiveDrawer.setAttribute('aria-hidden', String(!open));
    this.btnArchive.classList.toggle('active', open);
    if (open) {
      this._closePopovers();
      setTimeout(() => this.archiveSearch.focus(), 220);
    }
  }

  renderArchiveList(query = '') {
    const q = query.trim().toLowerCase();
    this.archiveList.innerHTML = '';

    const filtered = this.attacks.filter((a) => {
      if (!q) return true;
      const haystack = [
        a.title,
        a.actor,
        a.origin.name,
        a.origin.country,
        ...a.targets.map((t) => `${t.name} ${t.country}`),
        String(a.year),
        CATEGORIES[a.category]?.label || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding: 28px 12px; text-align: center; font-size: 13px; color: var(--text-muted);';
      empty.textContent = '검색 결과가 없습니다.';
      this.archiveList.appendChild(empty);
      return;
    }

    for (const attack of filtered) {
      const cat = CATEGORIES[attack.category] || CATEGORIES.cyberwar;
      const mm = String(attack.month).padStart(2, '0');
      const primaryTarget = attack.targets[0]?.name || '';
      const extra = attack.targets.length > 1 ? ` 외 ${attack.targets.length - 1}` : '';

      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'archive-item';
      if (this.selectedAttack?.id === attack.id) item.classList.add('selected');
      item.dataset.id = attack.id;
      item.innerHTML = `
        <div class="archive-item-top">
          <span class="archive-item-date">
            <span class="cat-dot" style="background:${cat.color}"></span>
            ${attack.year}.${mm}
          </span>
          <span class="archive-item-route">${attack.origin.name} &rarr; ${primaryTarget}${extra}</span>
        </div>
        <div class="archive-item-title">${attack.title}</div>
        <div class="archive-item-actor">${attack.actor}</div>
      `;
      item.addEventListener('click', () => {
        this.handlers.onArchiveSelect(attack);
        this.setArchiveDrawer(false);
      });
      this.archiveList.appendChild(item);
    }
  }

  updateTimelineDisplay({ monthIndex: intMonth, monthFloat, year, month, isSlowed }, occurredCount) {
    this.elYear.textContent = String(year);
    this.elMonth.textContent = String(month).padStart(2, '0');
    this.elEra.textContent = getEraForYear(year).label;
    this.elCount.textContent = String(occurredCount);

    const pct = Math.max(0, Math.min(100, (monthFloat / 323) * 100));
    this.scrubberFill.style.width = `${pct}%`;
    this.scrubberHead.style.left = `${pct}%`;
    this.scrubberTrack.setAttribute('aria-valuenow', String(intMonth));

    this.btnAutoSlow.classList.toggle('slowing', Boolean(isSlowed));
  }

  updatePlaybackState({ playing, speed, autoSlow }) {
    this.iconPause.classList.toggle('hidden', !playing);
    this.iconPlay.classList.toggle('hidden', playing);

    for (const btn of this.speedButtons) {
      btn.classList.toggle('active', Number(btn.dataset.speed) === speed);
    }

    this.btnAutoSlow.classList.toggle('active', Boolean(autoSlow));
  }

  updateCameraMode(mode) {
    for (const btn of this.camButtons) {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    }
  }

  updateCategoryFilters(activeCategories) {
    for (const [id, el] of this.filterItems.entries()) {
      const on = activeCategories.has(id);
      el.classList.toggle('dimmed', !on);
      const check = el.querySelector('.popover-check');
      if (check) check.innerHTML = on ? '&check;' : '';
    }
    for (const [id, el] of this.legendItems.entries()) {
      el.classList.toggle('dimmed', !activeCategories.has(id));
    }
    for (const tick of this.tickElements) {
      tick.classList.toggle('dimmed', !activeCategories.has(tick.dataset.category));
    }
  }

  setSoundState(enabled) {
    this.btnSound.classList.toggle('active', enabled);
    this.btnSound.setAttribute('aria-pressed', String(enabled));
    this.iconSoundOff.classList.toggle('hidden', enabled);
    this.iconSoundOn.classList.toggle('hidden', !enabled);
  }

  showBriefing(attack) {
    if (!attack) return;
    this.selectedAttack = attack;
    const cat = CATEGORIES[attack.category] || CATEGORIES.cyberwar;
    const mm = String(attack.month).padStart(2, '0');

    this.briefingDot.style.background = cat.color;
    this.briefingCategory.textContent = cat.label;
    this.briefingDate.textContent = `${attack.year}.${mm}`;
    this.briefingTitle.textContent = attack.title;

    this.briefingOrigin.textContent = `${attack.origin.name} (${attack.origin.country})`;
    const primaryTargets = attack.targets.slice(0, 3).map((t) => t.name).join(' · ');
    const overflow = attack.targets.length > 3 ? ` 외 ${attack.targets.length - 3}곳` : '';
    this.briefingTargets.textContent = `${primaryTargets}${overflow}`;

    this.briefingAttr.textContent = ATTRIBUTION_LABELS[attack.attribution] || '';
    this.briefingActor.textContent = attack.actor;
    this.briefingImpact.textContent = attack.impact;
    this.briefingSummary.textContent = attack.summary;

    // Retrigger subtle entrance animation
    this.briefingCard.classList.remove('hidden');
    this.briefingCard.style.animation = 'none';
    void this.briefingCard.offsetWidth;
    this.briefingCard.style.animation = '';

    // Highlight active row in archive drawer if rendered
    const items = this.archiveList.querySelectorAll('.archive-item');
    items.forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === attack.id);
    });
  }

  updateBeaconTooltip(attack, x, y) {
    if (!attack) {
      this.beaconTooltip.classList.add('hidden');
      return;
    }
    const mm = String(attack.month).padStart(2, '0');
    this.beaconTooltip.innerHTML = `<span class="beacon-tooltip-date">${attack.year}.${mm}</span>${attack.title}`;
    this.beaconTooltip.style.left = `${x}px`;
    this.beaconTooltip.style.top = `${y}px`;
    this.beaconTooltip.classList.remove('hidden');
  }

  /**
   * Synchronizes lightweight DOM callout pins for active origin & target cities.
   */
  updateCallouts(projectedCallouts) {
    const activeIds = new Set();

    for (const c of projectedCallouts) {
      activeIds.add(c.id);
      let el = this.calloutElements.get(c.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'city-callout';
        el.innerHTML = `
          <span class="city-callout-dot" style="background:${c.color}"></span>
          <span class="city-callout-name"></span>
          <span class="city-callout-tag"></span>
        `;
        el.querySelector('.city-callout-name').textContent = c.label;
        el.querySelector('.city-callout-tag').textContent = c.sublabel;
        this.calloutLayer.appendChild(el);
        this.calloutElements.set(c.id, el);
      }

      el.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0) translate3d(-50%, -140%, 0)`;
      el.style.opacity = c.opacity.toFixed(3);
    }

    for (const [id, el] of this.calloutElements.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        this.calloutElements.delete(id);
      }
    }
  }
}
