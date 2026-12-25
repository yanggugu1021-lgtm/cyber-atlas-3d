import './styles/main.css';
import { CYBER_ATTACKS, monthIndex } from './data/cyberAttacks.js';
import { SceneManager } from './scene/SceneManager.js';
import { TimelineEngine } from './engine/TimelineEngine.js';
import { SoundEngine } from './engine/SoundEngine.js';
import { HUDController } from './ui/HUDController.js';

async function bootstrap() {
  const container = document.getElementById('scene-container');
  const sound = new SoundEngine();

  let selectedAttackId = null;

  let hud = null;

  const sceneManager = new SceneManager(container, {
    onImpact(attack) {
      sound.playImpact(attack.severity || 3);
    },
    onCameraModeChange(mode) {
      if (hud) hud.updateCameraMode(mode);
    },
    onBeaconHover(attack, x, y) {
      if (hud) hud.updateBeaconTooltip(attack, x, y);
    },
    onBeaconClick(attack) {
      sound.playClick();
      selectedAttackId = attack.id;
      if (hud) hud.showBriefing(attack);
      sceneManager.cameraDirector.frameAttack(attack, { force: true, fast: true });
      sceneManager.vfx.syncHistoryBeacons(
        CYBER_ATTACKS,
        Math.floor(timeline.currentMonthFloat),
        timeline.activeCategories,
        selectedAttackId
      );
    },
  });

  const timeline = new TimelineEngine(CYBER_ATTACKS, {
    onMonthChange(state) {
      if (!hud) return;
      const occurred = timeline.getFilteredOccurredCount(state.monthIndex);
      hud.updateTimelineDisplay(state, occurred);
    },
    onStateChange(state) {
      if (hud) hud.updatePlaybackState(state);
    },
    onSeek(intMonth) {
      sceneManager.vfx.clearActiveEffects();
      sceneManager.vfx.syncHistoryBeacons(
        CYBER_ATTACKS,
        intMonth,
        timeline.activeCategories,
        selectedAttackId
      );
    },
    onFilterChange(activeCategories, intMonth) {
      if (!hud) return;
      hud.updateCategoryFilters(activeCategories);
      sceneManager.vfx.syncHistoryBeacons(
        CYBER_ATTACKS,
        intMonth,
        activeCategories,
        selectedAttackId
      );
      hud.updateTimelineDisplay(
        {
          monthIndex: intMonth,
          monthFloat: timeline.currentMonthFloat,
          year: 2000 + Math.floor(intMonth / 12),
          month: (intMonth % 12) + 1,
          isSlowed: timeline.slowTimer > 0,
        },
        timeline.getFilteredOccurredCount(intMonth)
      );
    },
    onAttackTriggered(attack, options = {}) {
      selectedAttackId = attack.id;
      const speedFactor = options.isDirectSeek
        ? 1.0
        : Math.max(0.85, Math.min(1.65, Math.sqrt(Math.max(1, timeline.speed))));

      sceneManager.vfx.launchAttack(attack, { speedFactor });
      sceneManager.vfx.syncHistoryBeacons(
        CYBER_ATTACKS,
        Math.floor(timeline.currentMonthFloat),
        timeline.activeCategories,
        selectedAttackId
      );

      sound.playLaunch(attack.severity || 3);
      if (hud) hud.showBriefing(attack);

      // Frame camera smoothly in Auto-Cinema mode (prioritize higher-severity strikes at ultra-high speed)
      if (sceneManager.cameraDirector.mode === 'auto') {
        if (options.isDirectSeek || timeline.speed <= 4 || attack.severity >= 4) {
          sceneManager.cameraDirector.frameAttack(attack);
        }
      }
    },
  });

  hud = new HUDController(CYBER_ATTACKS, {
    onCameraModeSelect(mode) {
      sound.playClick();
      sceneManager.cameraDirector.setMode(mode);
      if (mode === 'chase' && !sceneManager.vfx.getChaseTarget() && hud.selectedAttack) {
        sceneManager.vfx.launchAttack(hud.selectedAttack, { isReplay: true });
        sound.playLaunch(hud.selectedAttack.severity || 3);
      } else if (mode === 'auto' && hud.selectedAttack) {
        sceneManager.cameraDirector.frameAttack(hud.selectedAttack, { force: true });
      }
    },
    onRegionSelect(preset) {
      sound.playClick();
      sceneManager.cameraDirector.flyToLatLng(preset.lat, preset.lng, preset.distance);
    },
    onToggleCategory(categoryId) {
      sound.playClick();
      timeline.toggleCategory(categoryId);
    },
    onToggleSound() {
      return sound.toggle();
    },
    onTogglePlay() {
      sound.playClick();
      timeline.togglePlay();
    },
    onSetSpeed(speed) {
      sound.playClick();
      timeline.setSpeed(speed);
    },
    onToggleAutoSlow() {
      sound.playClick();
      timeline.setAutoSlow(!timeline.autoSlow);
    },
    onSeekMonth(targetMonthIdx) {
      timeline.seekToMonth(targetMonthIdx, { triggerCurrent: true });
    },
    onStepEvent(direction) {
      sound.playClick();
      const filtered = CYBER_ATTACKS.filter((a) => timeline.activeCategories.has(a.category));
      if (!filtered.length) return;
      const curM = Math.floor(timeline.currentMonthFloat);

      let target = null;
      if (direction > 0) {
        target = filtered.find((a) => monthIndex(a.year, a.month) > curM) || filtered[0];
      } else {
        for (let i = filtered.length - 1; i >= 0; i--) {
          if (monthIndex(filtered[i].year, filtered[i].month) < curM) {
            target = filtered[i];
            break;
          }
        }
        if (!target) target = filtered[filtered.length - 1];
      }
      if (target) {
        selectedAttackId = target.id;
        timeline.seekToMonth(monthIndex(target.year, target.month), { triggerCurrent: true });
        sceneManager.cameraDirector.frameAttack(target, { force: true, fast: true });
      }
    },
    onArchiveSelect(attack) {
      sound.playClick();
      selectedAttackId = attack.id;
      const m = monthIndex(attack.year, attack.month);
      timeline.seekToMonth(m, { triggerCurrent: false });
      sceneManager.vfx.launchAttack(attack, { isReplay: true });
      sceneManager.vfx.syncHistoryBeacons(
        CYBER_ATTACKS,
        m,
        timeline.activeCategories,
        selectedAttackId
      );
      hud.showBriefing(attack);
      sceneManager.cameraDirector.frameAttack(attack, { force: true, fast: true });
      sound.playLaunch(attack.severity || 3);
    },
    onReplayAttack(attack, options = {}) {
      sound.playClick();
      selectedAttackId = attack.id;
      sceneManager.vfx.launchAttack(attack, { isReplay: true });
      sound.playLaunch(attack.severity || 3);
      if (options.chase) {
        sceneManager.cameraDirector.setMode('chase');
      } else {
        sceneManager.cameraDirector.frameAttack(attack, { force: true, fast: true });
      }
    },
    onFocusAttack(attack) {
      sound.playClick();
      sceneManager.cameraDirector.setMode('auto');
      sceneManager.cameraDirector.frameAttack(attack, { force: true, fast: true });
    },
  });

  // Start at 2x speed so early 2000 incidents begin firing almost immediately
  timeline.setSpeed(2);

  // Sync initial UI state
  hud.updatePlaybackState({
    playing: timeline.playing,
    speed: timeline.speed,
    autoSlow: timeline.autoSlow,
  });
  hud.updateCategoryFilters(timeline.activeCategories);
  hud.updateCameraMode(sceneManager.cameraDirector.mode);

  // Load adaptive 3D Earth (110m mobile / 50m desktop) before starting timeline
  await sceneManager.init();

  // Kick off timeline cleanly from 2000.01
  timeline.seekToMonth(0, { triggerCurrent: true });

  // Main render + simulation loop
  sceneManager.start((dt) => {
    timeline.update(dt);
    hud.updateCallouts(sceneManager.getProjectedCallouts());
  });
}

bootstrap();
