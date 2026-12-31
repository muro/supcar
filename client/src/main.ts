import { weaponIcons } from './pickupArt.js';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/barlow-condensed/latin-900-italic.css';
import './styles.css';
import './menu.css';
import { INTERNET_PLAY } from '../../pairing/mode.js';
import { watchLocalNetworkAccess } from './pairing.js';
import { inviteUrl, PUBLIC_GAME, readInvite, roomParam } from './invites.js';
import { ToyStudio } from './toybox/studio.js';
import {
  CAR_CLASSES,
  CAR_PALETTE,
  CarClassId,
  DEFAULT_LAPS,
  GAME_MODES,
  GameEvent,
  GameModeId,
  GameState,
  LanInfo,
  MAX_PLAYERS,
  MG_LOCK_DELAY,
  RECOVERY_NITRO_COST,
  RoomSummary,
  queryTrackPoint,
  rankCars,
  snowCover,
  SURFACES,
  SpecialWeaponType,
  TRACKS,
  trackForMode,
  TrackId,
  WeatherSetting,
} from '@supcar/shared';
import { createCamera, updateDynamicCamera } from './camera.js';
import { SoundEngine } from './audio.js';
import {
  FLAME_ITEMS,
  getGarageLevel,
  HORN_ITEMS,
  LIVERY_ITEMS,
  loadGarageProfile,
  RoomRewards,
  ROOF_MOD_ITEMS,
  saveGarageProfile,
} from './cosmetics.js';
import { GameFeelEngine } from './feel.js';
import { InputController, SteerMode } from './input.js';
import { NetworkClient } from './network.js';
import { renderQrSvg } from './qr.js';
import { isCameraQrScanSupported, QrCameraScanner } from './qrScanner.js';
import { GameRenderer } from './renderer.js';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

// Safari fallback for <dialog closedby="any"> light-dismiss
function installDialogLightDismissFallback(): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

// Snapshots can arrive at 60 Hz on the host. Avoid replacing unchanged text nodes.
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

// Player names and other lobby text can come from another phone.
function escapeText(text: string | number): string {
  return String(text).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

function carPaint(color: string): string {
  return /^#[a-f0-9]{6}$/i.test(color) ? color : CAR_PALETTE[0];
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function weaponLabel(weapon: SpecialWeaponType | null, ammo: number): { main: string; sub: string } {
  if (!weapon) return { main: 'MG', sub: 'FIRE' };
  if (weapon === 'mine') return { main: `MINE ×${ammo}`, sub: 'DROP' };
  if (weapon === 'track_missile') return { main: `MISSILE ×${ammo}`, sub: 'LAUNCH' };
  if (weapon === 'blue_shell') return { main: `BLUE SHELL ×${ammo}`, sub: 'HUNT 1ST' };
  if (weapon === 'caltrops') return { main: `SPIKES ×${ammo}`, sub: 'DROP' };
  if (weapon === 'oil_slick') return { main: `OIL ×${ammo}`, sub: 'SLICK' };
  if (weapon === 'ripsaw') return { main: `SAW ×${ammo}`, sub: 'RICOCHET' };
  if (weapon === 'emp_pulse') return { main: 'EMP NOVA', sub: 'SHOCK' };
  return { main: 'ORBIT', sub: 'SPIN x3' };
}

function bootstrap(): void {
  installDialogLightDismissFallback();

  // Register offline PWA service worker in production; unregister in dev so live reload is never cached
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    if (import.meta.env.PROD) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => r.unregister()))
        .catch(() => {});
    }
  }

  const canvas = byId<HTMLCanvasElement>('game-canvas');
  const vehicleCanvas = byId<HTMLCanvasElement>('vehicle-model');
  const still = byId<HTMLImageElement>('vehicle-still');
  let studio: ToyStudio | undefined;
  try {
    studio = new ToyStudio(vehicleCanvas);
  } catch {
    // Older phones may not provide WebGL2. Keep the whole menu and the canvas race playable.
    vehicleCanvas.hidden = true;
    still.hidden = false;
  }
  const renderer = new GameRenderer(canvas, studio);
  const camera = createCamera();
  const sound = new SoundEngine();
  const feel = new GameFeelEngine();
  const scanner = new QrCameraScanner();

  // DOM refs
  const homeOverlay = byId<HTMLElement>('home-overlay');
  const roomOverlay = byId<HTMLElement>('room-overlay');
  const hudOverlay = byId<HTMLElement>('hud-overlay');
  const resultsOverlay = byId<HTMLElement>('results-overlay');

  const connBadge = byId<HTMLElement>('conn-badge');
  const gamepadBadge = byId<HTMLElement>('gamepad-badge');
  const garagePill = byId<HTMLElement>('garage-pill');
  const nameInput = byId<HTMLInputElement>('player-name-input');
  const joinDialog = byId<HTMLDialogElement>('join-dialog');
  const raceDialog = byId<HTMLDialogElement>('race-dialog');
  const joinError = byId('join-error');
  byId('btn-join-lobby').addEventListener('click', () => {
    showError('');
    setHostAddress('');
    externalLobby.hidden = true;
    joinDialog.showModal();
    if (net.serverAvailable) {
      if (!input.isTouchDevice) roomCodeInput.focus();
    } else {
      startPhoneLobbyPolling();
    }
  });
  for (const id of ['choose-mode', 'choose-track']) {
    byId(id).addEventListener('click', () => {
      raceDialog.showModal();
      const picker = id === 'choose-mode' ? homeModePicker : homeTrackPicker;
      picker.querySelector<HTMLButtonElement>('.is-active')?.focus();
    });
  }
  const classTagline = byId<HTMLElement>('class-tagline');
  const homeModePicker = byId<HTMLElement>('home-mode-picker');
  const homeModeTagline = byId<HTMLElement>('home-mode-tagline');
  const homeTrackPicker = byId<HTMLElement>('home-track-picker');
  const colorPicker = byId<HTMLElement>('color-picker');
  const homeError = byId<HTMLElement>('home-error');
  const serverActions = byId<HTMLElement>('server-actions');
  const btnRefreshLobbies = byId<HTMLButtonElement>('btn-refresh-lobbies');
  const roomListEl = byId<HTMLUListElement>('room-list');
  const lanUrlHint = byId<HTMLElement>('lan-url-hint');
  if (INTERNET_PLAY) byId('phone-network').textContent = 'Wi-Fi or mobile data';
  const phoneJoinHint = INTERNET_PLAY
    ? lanUrlHint.textContent
    : 'Connect to the host’s Wi-Fi. Tap an open lobby above, or enter the code or link.';
  lanUrlHint.textContent = phoneJoinHint;
  const roomCodeInput = byId<HTMLInputElement>('room-code-input');

  const phoneInvite = byId('phone-invite');
  const phoneAction = byId<HTMLButtonElement>('phone-code-action');
  const phoneInstructions = byId('phone-instructions');
  if (window.isSecureContext) {
    void watchLocalNetworkAccess(blocked => {
      for (const warning of document.querySelectorAll<HTMLElement>('[data-network-warning]')) {
        warning.hidden = !blocked;
        warning.textContent = blocked
          ? 'Local network access is blocked on this phone. Open this site’s permissions, allow Local network access, then rejoin.'
          : '';
      }
    });
  }
  const joinStatus = byId('join-status');
  const joinHostAddress = byId<HTMLElement>('join-host-address');
  const joinButton = byId<HTMLButtonElement>('btn-join-code');
  let hostAddress = '';
  let phoneCode: string | null = '';
  let phoneCodeProblem: string | undefined;

  const roomModeLabel = byId<HTMLElement>('room-mode-label');
  const roomCodeHeading = byId<HTMLElement>('room-code-heading');
  const lobbyQrCard = byId<HTMLElement>('lobby-qr-card');
  const lobbyInlineQr = byId<HTMLElement>('lobby-inline-qr');
  const lobbyJoinUrl = byId<HTMLElement>('lobby-join-url');
  const lobbyClassPicker = byId<HTMLElement>('lobby-class-picker');
  const btnToggleReady = byId<HTMLButtonElement>('btn-toggle-ready');
  const readySummary = byId<HTMLElement>('ready-summary');
  const guestWaitHint = byId<HTMLElement>('guest-wait-hint');
  const hostControls = byId<HTMLElement>('host-controls');
  const modeSelector = byId<HTMLElement>('mode-selector');
  const trackSelector = byId<HTMLElement>('track-selector');
  const weatherSelector = byId<HTMLElement>('weather-selector');
  const lapsGroup = byId<HTMLElement>('laps-group');
  const lapsSelector = byId<HTMLElement>('laps-selector');
  const botCountRange = byId<HTMLInputElement>('bot-count-range');
  const botCountVal = byId<HTMLElement>('bot-count-val');
  const rosterCount = byId<HTMLElement>('roster-count');
  const rosterList = byId<HTMLUListElement>('roster-list');
  const btnLobbyInvite = byId<HTMLButtonElement>('btn-lobby-invite');
  const btnStartMatch = byId<HTMLButtonElement>('btn-start-match');
  const joiningHint = byId('joining-hint');
  let joiningPhones = 0;
  let confirmStart = false;

  const hudRank = byId<HTMLElement>('hud-rank');
  const hudField = byId<HTMLElement>('hud-field');
  const hudScore = byId<HTMLElement>('hud-score');
  const hudTimer = byId<HTMLElement>('hud-timer');
  const hudLapLabel = byId<HTMLElement>('hud-lap-label');
  const hudLap = byId<HTMLElement>('hud-lap');
  const bossHudBar = byId<HTMLElement>('boss-hud-bar');
  const bossHudTitle = byId<HTMLElement>('boss-hud-title');
  const bossHudHp = byId<HTMLElement>('boss-hud-hp');
  const bossHudFill = byId<HTMLElement>('boss-hud-fill');
  const killFeedEl = byId<HTMLUListElement>('kill-feed');
  const countdownBanner = byId<HTMLElement>('countdown-banner');
  const worldEventBanner = byId<HTMLElement>('world-event-banner');
  const hudHpLabel = byId<HTMLElement>('hud-hp-label');
  const hudHpFill = byId<HTMLElement>('hud-hp-fill');
  const hudNitroFill = byId<HTMLElement>('hud-nitro-fill');
  const hudMgStatus = byId<HTMLElement>('hud-mg-status');
  const hudWeapon = byId<HTMLElement>('hud-weapon');

  const weaponName = byId('weapon-name');
  const weaponAmmo = byId('weapon-ammo');
  const weaponGlyph = document.querySelector<SVGPathElement>('#weapon-glyph')!;
  const touchControlsEl = byId<HTMLElement>('touch-controls');
  const directStickWrap = byId<HTMLElement>('direct-stick-wrap');
  const lrButtonsWrap = byId<HTMLElement>('lr-buttons-wrap');
  const touchStickBase = byId<HTMLElement>('touch-stick-base');
  const touchStickKnob = byId<HTMLElement>('touch-stick-knob');
  const directBrakeBtn = byId<HTMLButtonElement>('btn-direct-brake');
  const steerLeftBtn = byId<HTMLButtonElement>('btn-steer-left');
  const steerRightBtn = byId<HTMLButtonElement>('btn-steer-right');
  const touchBrakeBtn = byId<HTMLButtonElement>('btn-touch-brake');
  const tiltBrakeBtn = byId<HTMLButtonElement>('btn-tilt-brake');
  const tiltHud = byId<HTMLElement>('tilt-hud');
  const tiltIndicator = byId<HTMLElement>('tilt-indicator');
  const touchFireBtn = byId<HTMLButtonElement>('touch-fire-btn');
  const touchBoostBtn = byId<HTMLButtonElement>('touch-boost-btn');
  const touchHornBtn = byId<HTMLButtonElement>('touch-horn-btn');
  const fireBtnLabel = byId<HTMLElement>('fire-btn-label');
  const fireBtnSub = byId<HTMLElement>('fire-btn-sub');

  const resultsEyebrow = byId<HTMLElement>('results-eyebrow');
  const winnerHeading = byId<HTMLElement>('winner-heading');
  const resultsXpBanner = byId<HTMLElement>('results-xp-banner');
  const awardsGrid = byId<HTMLElement>('awards-grid');
  const resultsList = byId<HTMLOListElement>('results-list');
  const btnRematch = byId<HTMLButtonElement>('btn-rematch');

  // Native Modal Dialogs
  const pauseDialog = byId<HTMLDialogElement>('pause-dialog');
  const reconnectDialog = byId<HTMLDialogElement>('reconnect-dialog');
  const garageDialog = byId<HTMLDialogElement>('garage-dialog');
  const garageSummary = byId<HTMLElement>('garage-summary');
  const garageLiveries = byId<HTMLElement>('garage-liveries');
  const garageRoofs = byId<HTMLElement>('garage-roofs');
  const garageFlames = byId<HTMLElement>('garage-flames');
  const garageHorns = byId<HTMLElement>('garage-horns');
  const btnPauseToLobby = byId<HTMLButtonElement>('btn-pause-to-lobby');
  const lanDialog = byId<HTMLDialogElement>('lan-dialog');
  const lanQrBox = byId<HTMLElement>('lan-qr-box');
  const lanUrlCode = byId<HTMLElement>('lan-url-code');

  const p2pDialog = byId<HTMLDialogElement>('p2p-dialog');
  const p2pDialogTitle = byId<HTMLElement>('p2p-dialog-title');
  const p2pHostFlow = byId<HTMLElement>('p2p-host-flow');
  const p2pGuestFlow = byId<HTMLElement>('p2p-guest-flow');
  const p2pOfferQr = byId<HTMLElement>('p2p-offer-qr');
  const p2pGuestStep2 = byId<HTMLElement>('p2p-guest-step2');
  const p2pAnswerQr = byId<HTMLElement>('p2p-answer-qr');
  const p2pHostAddress = byId<HTMLElement>('p2p-host-address');
  const p2pStatus = byId<HTMLElement>('p2p-status');
  const hostScannerWrap = byId<HTMLElement>('host-scanner-wrap');
  const hostScanVideo = byId<HTMLVideoElement>('host-scan-video');
  const guestScannerWrap = byId<HTMLElement>('guest-scanner-wrap');
  const guestScanVideo = byId<HTMLVideoElement>('guest-scan-video');
  const btnScanAnswer = byId<HTMLButtonElement>('btn-scan-answer');
  const btnScanOffer = byId<HTMLButtonElement>('btn-scan-offer');

  const controlsDialog = byId<HTMLDialogElement>('controls-dialog');
  const chkAutoGas = byId<HTMLInputElement>('chk-auto-gas');
  const chkShowTouch = byId<HTMLInputElement>('chk-show-touch');
  const dlgTiltActions = byId<HTMLElement>('dlg-tilt-actions');
  const dlgControlsStatus = byId<HTMLElement>('dlg-controls-status');

  for (const dlg of [pauseDialog, lanDialog, p2pDialog, controlsDialog, garageDialog]) {
    dlg.addEventListener('close', () => {
      dlg.returnValue = '';
      scanner.stop();
      hostScannerWrap.hidden = true;
      guestScannerWrap.hidden = true;
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape') return;
    if (
      pauseDialog.open ||
      reconnectDialog.open ||
      lanDialog.open ||
      p2pDialog.open ||
      controlsDialog.open ||
      garageDialog.open
    ) {
      return;
    }
    const phase = net.latestState?.phase;
    if (phase === 'countdown' || phase === 'racing') {
      e.preventDefault();
      openPauseMenu();
    }
  });

  // Persisted racer prefs & Local Garage Passport
  const garage = loadGarageProfile();
  const savedClass = localStorage.getItem('supcar_class') as CarClassId | null;
  let selectedClass: CarClassId = savedClass && CAR_CLASSES[savedClass] ? savedClass : 'light';
  const factoryPaint = () => selectedClass === 'balanced' ? CAR_PALETTE[1] : CAR_PALETTE[0];
  // Keep the matching swatch selected for drivers who picked an older shade.
  const savedPaint = localStorage.getItem('supcar_color');
  const previousPalette = ['#ff3b30', '#00d4ff', '#ffd60a', '#32d74b', '#ff9f0a', '#bf5af2'];
  let selectedColor: string = savedPaint
    ? CAR_PALETTE[previousPalette.indexOf(savedPaint)] ?? savedPaint
    : factoryPaint();
  let selectedMode: GameModeId = 'race';
  let selectedTrack: TrackId = 'amiga_circuit';
  let selectedWeather: WeatherSetting = 'dynamic';
  let worldBannerTimer: ReturnType<typeof setTimeout> | null = null;
  const showWorldBanner = (text: string, color = '#ffd60a') => {
    worldEventBanner.textContent = text;
    worldEventBanner.style.borderColor = color;
    worldEventBanner.style.color = color;
    worldEventBanner.hidden = false;
    if (worldBannerTimer) clearTimeout(worldBannerTimer);
    worldBannerTimer = setTimeout(() => {
      worldEventBanner.hidden = true;
    }, 2200);
  };
  nameInput.value = localStorage.getItem('supcar_name') || `RACER${Math.floor(10 + Math.random() * 89)}`;
  let lanInfo: LanInfo | null = null;
  let currentOfferCode = '';
  let currentAnswerCode = '';
  let lastCountdownNum = -1;
  let lastRenderedPhase: GameState['phase'] | null = null;
  let rewards = new RoomRewards(garage);

  const syncGarageUI = () => {
    const lvl = getGarageLevel(garage.xp);
    garagePill.textContent = `LVL ${lvl}   /   ${garage.scrap} SCRAP`;
    garageSummary.textContent = `Level ${lvl} (${garage.xp} XP) · ${garage.scrap} Scrap · ${garage.wins} Wins · ${garage.kills} Wrecks`;

    const renderGroup = <T extends string>(
      container: HTMLElement,
      items: { id: T; label: string; cost: number }[],
      unlocked: T[],
      equippedId: T,
      onPick: (id: T) => void
    ) => {
      container.innerHTML = '';
      for (const item of items) {
        const isUnlocked = unlocked.includes(item.id);
        const isEquipped = equippedId === item.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cosmetic-btn${isEquipped ? ' is-equipped' : ''}${!isUnlocked ? ' is-locked' : ''}`;
        btn.innerHTML = `<span>${item.label}</span><span class="cosmetic-cost">${isEquipped ? '✓' : isUnlocked ? 'USE' : `${item.cost}⚙`}</span>`;
        btn.addEventListener('click', () => {
          sound.unlock();
          if (!isUnlocked) {
            if (garage.scrap < item.cost) {
              garageSummary.textContent = `Need ${item.cost} Scrap (you have ${garage.scrap}). Play matches to earn more!`;
              return;
            }
            garage.scrap -= item.cost;
            unlocked.push(item.id);
          }
          onPick(item.id);
          saveGarageProfile(garage);
          syncGarageUI();
          if (net.latestState?.phase === 'lobby') {
            net.send({ type: 'update_player', cosmetics: garage.equipped });
          }
        });
        container.appendChild(btn);
      }
    };

    renderGroup(garageLiveries, LIVERY_ITEMS, garage.unlockedLiveries, garage.equipped.livery, (id) => {
      garage.equipped.livery = id;
    });
    renderGroup(garageRoofs, ROOF_MOD_ITEMS, garage.unlockedRoofMods, garage.equipped.roofMod, (id) => {
      garage.equipped.roofMod = id;
    });
    renderGroup(garageFlames, FLAME_ITEMS, garage.unlockedFlames, garage.equipped.flameColor, (id) => {
      garage.equipped.flameColor = id;
    });
    renderGroup(garageHorns, HORN_ITEMS, garage.unlockedHorns, garage.equipped.horn, (id) => {
      garage.equipped.horn = id;
      sound.playHorn(id);
    });
  };
  syncGarageUI();

  byId('btn-open-garage').addEventListener('click', () => {
    sound.unlock();
    syncGarageUI();
    garageDialog.showModal();
  });
  byId('btn-lobby-garage').addEventListener('click', () => {
    sound.unlock();
    syncGarageUI();
    garageDialog.showModal();
  });
  byId('btn-test-horn').addEventListener('click', () => {
    sound.unlock();
    sound.playHorn(garage.equipped.horn);
  });

  const outlines = new Map<TrackId, string>();
  for (const track of Object.values(TRACKS)) {
    const scale = Math.min(100 / track.worldWidth, 72 / track.worldHeight);
    const project = (s: { x: number; y: number }) => {
      const x = 50 + (s.x - track.worldWidth / 2) * scale;
      const y = 36 + (s.y - track.worldHeight / 2) * scale;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    };
    const path = track.samples.filter((_, i) => i % 3 === 0).map(project);
    const outline = 'M' + path.join('L') + 'Z';
    const lanes = track.shortcuts.map(lane => `<path stroke-width="3" stroke-dasharray="5 3" d="M${lane.points.map(project).join('L')}"/>`).join('');
    outlines.set(track.id, outline);
    const button = document.createElement('button');
    button.dataset.homeTrack = track.id;
    button.className = 'seg-btn';
    button.innerHTML = `<svg viewBox="0 0 100 72" aria-hidden="true"><path d="${outline}"/>${lanes}</svg>${track.name}`;
    homeTrackPicker.append(button);
  }
  const weatherNames = { clear: 'Sun', rain: 'Rain', snow: 'Snow', night: 'Night' };
  const homeWeather = byId('home-weather');
  for (const option of weatherSelector.querySelectorAll('button')) {
    const button = option.cloneNode(true) as HTMLButtonElement;
    homeWeather.append(button);
    button.addEventListener('click', () => {
      selectedWeather = button.dataset.weather as WeatherSetting;
      syncTrackPickerUI();
    });
  }
  const syncTrackPickerUI = () => {
    const track = TRACKS[selectedTrack];
    const forecast = selectedWeather === 'dynamic'
      ? track.conditions.map(w => weatherNames[w]).join(' / ') : weatherNames[selectedWeather];
    byId('track-conditions').textContent = 'Track · ' + forecast;
    byId('track-description').textContent = track.subtitle;
    const dynamic = track.conditions[0] === 'night' ? 'Night race with passing rain showers.' :
      track.conditions[0] === 'snow' ? 'Snow showers and sunny spells. The ice stays all race.' :
      'Clear skies with passing rain showers.';
    byId('weather-note').textContent = {
      dynamic,
      clear: 'Clear skies and good visibility.',
      rain: 'Brake earlier on wet roads, especially on steel and cobbles.',
      snow: 'Stay on the packed snow. Deep snow slows you down.',
      night: 'Watch the road markers in your headlights.',
    }[selectedWeather];
    for (const button of homeWeather.querySelectorAll('button')) {
      const active = button.dataset.weather === selectedWeather;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    byId('track-name').textContent = TRACKS[selectedTrack].name;
    byId('track-outline').querySelector('path')!.setAttribute('d', outlines.get(selectedTrack)!);
    for (const btn of homeTrackPicker.querySelectorAll<HTMLButtonElement>('[data-home-track]')) {
      btn.classList.toggle('is-active', btn.dataset.homeTrack === selectedTrack);
      btn.setAttribute('aria-pressed', String(btn.dataset.homeTrack === selectedTrack));
      const id = btn.dataset.homeTrack as TrackId;
      btn.disabled = trackForMode(selectedMode, id) !== id;
    }
  };
  for (const btn of homeTrackPicker.querySelectorAll<HTMLButtonElement>('[data-home-track]')) {
    btn.addEventListener('click', () => {
      selectedTrack = btn.dataset.homeTrack as TrackId;
      syncTrackPickerUI();
    });
  }
  syncTrackPickerUI();

  const syncModeUI = () => {
    const meta = GAME_MODES[selectedMode];
    byId('mode-name').textContent = meta.label;
    homeModeTagline.textContent = `${meta.label} · ${meta.tagline}`;
    for (const btn of homeModePicker.querySelectorAll<HTMLButtonElement>('[data-home-mode]')) {
      btn.classList.toggle('is-active', btn.dataset.homeMode === selectedMode);
    }
  };
  for (const btn of homeModePicker.querySelectorAll<HTMLButtonElement>('[data-home-mode]')) {
    btn.addEventListener('click', () => {
      selectedMode = btn.dataset.homeMode as GameModeId;
      selectedTrack = GAME_MODES[selectedMode].defaultTrack;
      syncModeUI();
      syncTrackPickerUI();
    });
  }
  syncModeUI();

  const classes: CarClassId[] = ['light', 'balanced', 'bike', 'heavy', 'chariot'];
  const traits = {
    balanced: 'Rally · All-rounder', bike: 'Bike · Side strikes', heavy: 'Truck · Armored plow',
    light: 'Coupe · Drift turbo', chariot: 'Chariot · Wheel blades',
  };
  const syncClassUI = () => {
    const spec = CAR_CLASSES[selectedClass];
    byId('class-name').textContent = spec.label;
    classTagline.textContent = `${traits[selectedClass]} · ${spec.maxHp} HP`;
    if (!studio) still.src = `./assets/rally/${selectedClass}.webp`;
  };
  const stepClass = (direction: number) => {
    selectedClass = classes[(classes.indexOf(selectedClass) + direction + classes.length) % classes.length];
    localStorage.setItem('supcar_class', selectedClass);
    if (!localStorage.getItem('supcar_color')) {
      selectedColor = factoryPaint();
      renderSwatches();
    }
    syncClassUI();
  };
  byId('prev-class').addEventListener('click', () => stepClass(-1));
  byId('next-class').addEventListener('click', () => stepClass(1));
  window.addEventListener('keydown', e => {
    if (homeOverlay.hidden || document.querySelector('dialog[open]') || e.target === nameInput) return;
    if (e.key === 'ArrowLeft') stepClass(-1);
    if (e.key === 'ArrowRight') stepClass(1);
  });
  syncClassUI();

  // Build car paint swatches
  const renderSwatches = () => {
    if (!studio) {
      const hues = [0, 222, 48, 138, 27, 276];
      still.style.filter = `hue-rotate(${hues[CAR_PALETTE.findIndex(hex => hex === selectedColor)] ?? 0}deg)`;
    }
    colorPicker.innerHTML = '';
    for (const hex of CAR_PALETTE) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `color-swatch${hex === selectedColor ? ' is-selected' : ''}`;
      btn.style.backgroundColor = hex;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(hex === selectedColor));
      btn.setAttribute('aria-label', `Car color ${hex}`);
      btn.addEventListener('click', () => {
        selectedColor = hex;
        localStorage.setItem('supcar_color', hex);
        renderSwatches();
      });
      colorPicker.appendChild(btn);
    }
  };
  renderSwatches();

  nameInput.addEventListener('change', () => {
    localStorage.setItem('supcar_name', nameInput.value.trim().slice(0, 14));
  });

  const showError = (msg: string) => {
    joinError.textContent = msg;
    joinError.hidden = !msg || !joinDialog.open;
    homeError.textContent = msg;
    homeError.hidden = !msg || joinDialog.open || p2pDialog.open;
  };

  // Saved steering mode (default Direct Stick on phones so steering never flips upside-down)
  const savedMode = localStorage.getItem('supcar_steer_mode');
  const initialSteerMode: SteerMode =
    savedMode === 'buttons' || savedMode === 'direct' ? savedMode : 'direct';

  // Input Controller (Direct Stick + L/R Buttons + Tilt + Gamepad + Keyboard)
  function toggleMute() {
    sound.unlock();
    const muted = sound.toggleMute();
    for (const button of [byId('btn-home-mute'), byId('btn-hud-mute')]) {
      button.setAttribute('aria-label', muted ? 'Enable sound' : 'Mute sound');
      button.querySelector('use')!.setAttribute('href', muted ? '#i-muted' : '#i-speaker');
    }
  }
  const input = new InputController({
    initialMode: initialSteerMode,
    onMuteToggle: toggleMute,
    onAnyUserGesture: () => sound.unlock(),
    onStatusChange: ({ gamepadName, steerMode }) => {
      gamepadBadge.hidden = !gamepadName;
      if (gamepadName) {
        gamepadBadge.textContent = 'Controller Ready';
      }
      syncSteerModeUI(steerMode);
      updateTouchVisibility();
    },
  });

  input.bindCanvasMouseFire(canvas, () => sound.unlock());
  input.bindTouchControls({
    stickBase: touchStickBase,
    directBrakeBtn,
    steerLeftBtn,
    steerRightBtn,
    brakeBtn: touchBrakeBtn,
    tiltBrakeZone: tiltBrakeBtn,
    fireBtn: touchFireBtn,
    boostBtn: touchBoostBtn,
    hornBtn: touchHornBtn,
    onGesture: () => sound.unlock(),
  });

  chkShowTouch.checked = localStorage.getItem('supcar_show_touch') === 'true';

  const syncSteerModeUI = (mode: SteerMode) => {
    byId('dlg-mode-direct').classList.toggle('is-active', mode === 'direct');
    byId('dlg-mode-buttons').classList.toggle('is-active', mode === 'buttons');
    byId('dlg-mode-tilt').classList.toggle('is-active', mode === 'tilt');

    directStickWrap.hidden = mode !== 'direct';
    lrButtonsWrap.hidden = mode !== 'buttons';
    tiltHud.hidden = mode !== 'tilt';
    dlgTiltActions.hidden = mode !== 'tilt';
  };
  syncSteerModeUI(initialSteerMode);

  const applySteerMode = async (mode: SteerMode) => {
    sound.unlock();
    const res = await input.setSteerMode(mode);
    if (!res.ok) {
      dlgControlsStatus.textContent = res.message ?? 'Tilt mode unavailable.';
      showError(res.message ?? 'Tilt mode unavailable.');
      return;
    }
    if (mode !== 'tilt') {
      localStorage.setItem('supcar_steer_mode', mode);
    }
    dlgControlsStatus.textContent =
      mode === 'tilt'
        ? 'Tilt active — hold phone comfortably and tap Zero to calibrate.'
        : mode === 'buttons'
          ? 'Left / Right arcade buttons active.'
          : 'Direct Stick active — push toward the direction you want to drive.';
    showError('');
  };

  byId('dlg-mode-direct').addEventListener('click', () => void applySteerMode('direct'));
  byId('dlg-mode-buttons').addEventListener('click', () => void applySteerMode('buttons'));
  byId('dlg-mode-tilt').addEventListener('click', () => void applySteerMode('tilt'));
  byId('btn-tilt-cal').addEventListener('click', () => input.calibrateTilt());
  byId('btn-dlg-calibrate').addEventListener('click', () => {
    input.calibrateTilt();
    dlgControlsStatus.textContent = 'Tilt center calibrated!';
  });

  chkAutoGas.addEventListener('change', () => {
    input.setAutoThrottle(chkAutoGas.checked);
  });
  chkShowTouch.addEventListener('change', () => {
    localStorage.setItem('supcar_show_touch', String(chkShowTouch.checked));
    updateTouchVisibility();
  });

  const updateTouchVisibility = () => {
    const show = !hudOverlay.hidden && (chkShowTouch.checked || input.isTouchDevice || input.mode === 'tilt');
    if (touchControlsEl.hidden === show) touchControlsEl.hidden = !show;
  };

  // The game fills the page. After zoom or a keyboard resize, only part of it
  // may be visible. Keep the race buttons anchored to the visible corners.
  const viewport = window.visualViewport;
  const fitRaceHud = () => {
    if (hudOverlay.hidden) return;
    updateTouchVisibility();
    if (!viewport || !viewport.width || !viewport.height) return;
    const scale = viewport.scale || 1;
    hudOverlay.style.width = `${viewport.width * scale}px`;
    hudOverlay.style.height = `${viewport.height * scale}px`;
    hudOverlay.style.transform = `translate(${viewport.pageLeft}px, ${viewport.pageTop}px) scale(${1 / scale})`;
  };
  viewport?.addEventListener('resize', fitRaceHud);
  viewport?.addEventListener('scroll', fitRaceHud);
  window.addEventListener('pageshow', fitRaceHud);
  window.addEventListener('focus', fitRaceHud);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) fitRaceHud();
  });

  // Network Client (handles WS Local Server + Phone Host P2P + Phone Guest P2P)
  const net = new NetworkClient({
    onServerStatus: (online) => {
      serverActions.hidden = false;
      btnRefreshLobbies.hidden = online;
      byId('btn-open-lan-qr').hidden = !online;
      connBadge.textContent = online ? 'Wi-Fi connected' : 'Phone mode';
      if (online) {
        stopPhoneLobbyPolling();
        if (pendingLan && joinDialog.open) joinLan(pendingLan);
        void net.fetchLanInfo().then((info) => {
          lanInfo = info;
          if (net.mode === 'ws' && net.latestState?.phase === 'lobby') syncScreens(net.latestState);
          if (info) {
            lanUrlHint.textContent = info.primaryUrl;
          }
        });
      } else {
        lanUrlHint.textContent = phoneJoinHint;
        if (joinDialog.open) startPhoneLobbyPolling();
      }
    },
    onRoomList: (rooms) => renderRoomList(rooms),
    onPairingStatus: (message, alert = '') => {
      if (net.mode === 'phone_guest') {
        if (p2pDialog.open) p2pStatus.textContent = message;
        else joinStatus.textContent = message;
      } else {
        byId('phone-usage').textContent = message;
        byId('phone-details').hidden = !message;
        byId('phone-alert').textContent = alert;
        byId('phone-alert').hidden = !alert;
      }
    },
    onHostAddress: (address) => setHostAddress(address),
    onPhoneCode: (code, problem) => {
      phoneCode = code;
      phoneCodeProblem = problem;
      if (net.latestState?.phase === 'lobby') showPhoneCode();
    },
    onReconnecting: (active) => {
      if (active) {
        for (const dialog of [pauseDialog, lanDialog, controlsDialog, garageDialog]) dialog.close();
        syncScreens(null);
        reconnectDialog.showModal();
      } else reconnectDialog.close();
    },
    onRoomJoined: (_code, state, _mode, resumed) => {
      if (!resumed) {
        rewards = new RoomRewards(garage);
        resultsXpBanner.hidden = true;
      }
      setJoining(false);
      showError('');
      p2pDialog.close();
      joinDialog.close();
      renderer.clearEffects();
      feel.reset();
      lastCountdownNum = -1;
      const local = state.cars.find(car => car.id === net.playerId);
      if (local) Object.assign(camera, createCamera(local.x, local.y));
      syncScreens(state);
    },
    onState: (state, newEvents) => {
      if (state.phase === 'countdown' && lastRenderedPhase !== 'countdown') {
        renderer.clearEffects();
        feel.reset();
        const local = state.cars.find(car => car.id === net.playerId);
        if (local) Object.assign(camera, createCamera(local.x, local.y));
        lastCountdownNum = -1;
      }
      handleStateEvents(state, newEvents);
      if (state.phase !== lastRenderedPhase || state.phase === 'lobby') {
        syncScreens(state);
      }
      if (!hudOverlay.hidden) updateHud(state);
    },
    onError: (message) => {
      setJoining(false);
      if (!net.latestState && homeOverlay.hidden) syncScreens(null);
      showError(message);
      p2pStatus.textContent = message;
      if (joinDialog.open && !net.serverAvailable) void refreshPhoneLobbies(false);
    },
    onJoiningChange: count => {
      if (count === joiningPhones) return;
      joiningPhones = count;
      confirmStart = false;
      updateStartButton();
    },
    onPeerCountChange: (count) => {
      if (net.mode === 'phone_host') {
        if (count >= MAX_PLAYERS - 1 && p2pDialog.open) p2pDialog.close();
        p2pStatus.textContent =
          count > 0 ? `${count} phone(s) linked!` : '';
        if (net.latestState) syncScreens(net.latestState);
      }
    },
  });

  // The static Pages site only offers phone pairing. LAN installations have a game server.
  if (location.hostname !== 'aidistillery.dev') net.connect();

  let phoneUrl = '';
  const phoneQr = byId<HTMLButtonElement>('phone-qr');
  const phoneShare = byId<HTMLButtonElement>('phone-share');
  const externalLobby = byId<HTMLAnchorElement>('external-lobby');
  let pendingLan: string | null = null;
  let lanTimeout: ReturnType<typeof setTimeout> | undefined;
  let lobbyPollTimer: ReturnType<typeof setInterval> | null = null;
  let phoneLobbyQuery = 0;

  async function refreshPhoneLobbies(showLoading = false): Promise<void> {
    if (net.serverAvailable || !joinDialog.open) return;
    const query = ++phoneLobbyQuery;
    if (showLoading) {
      roomListEl.innerHTML = '<li class="room-empty">Looking for lobbies on your Wi-Fi…</li>';
    }
    const lobbies = await net.fetchPhoneLobbies();
    if (query !== phoneLobbyQuery || net.serverAvailable || !joinDialog.open) return;
    if (lobbies === null) {
      roomListEl.innerHTML = '<li class="room-empty">Could not check for Wi-Fi lobbies. Enter a code below or use Offline QR.</li>';
      return;
    }
    renderRoomList(lobbies);
  }

  function startPhoneLobbyPolling(): void {
    stopPhoneLobbyPolling();
    if (net.serverAvailable) return;
    void refreshPhoneLobbies(true);
    lobbyPollTimer = setInterval(() => {
      if (joinDialog.open && !net.serverAvailable && !document.hidden && !joinButton.disabled) {
        void refreshPhoneLobbies(false);
      }
    }, 5000);
  }

  function stopPhoneLobbyPolling(): void {
    phoneLobbyQuery++;
    if (lobbyPollTimer) {
      clearInterval(lobbyPollTimer);
      lobbyPollTimer = null;
    }
  }

  btnRefreshLobbies.addEventListener('click', () => {
    sound.unlock();
    void refreshPhoneLobbies(true);
  });

  function lanHostAddress(): string {
    const raw = lanInfo?.primaryUrl || location.href;
    try {
      const url = new URL(raw);
      const port = url.port || (url.protocol === 'https:' ? '443' : '80');
      return `${url.hostname}:${port}`;
    } catch {
      return location.host;
    }
  }

  function setHostAddress(address: string) {
    hostAddress = address;
    const text = address ? `Host: ${address}` : '';
    joinHostAddress.textContent = text;
    joinHostAddress.hidden = !text || !joinDialog.open;
    p2pHostAddress.textContent = text;
    p2pHostAddress.hidden = !text || !p2pDialog.open;
    if (net.mode === 'phone_guest' && net.latestState?.phase === 'lobby') {
      roomModeLabel.textContent = address ? `Connected to ${address}` : 'Connected to host';
    }
  }

  function setJoining(busy: boolean) {
    if (!busy) {
      clearTimeout(lanTimeout);
      pendingLan = null;
    }
    joinButton.disabled = roomCodeInput.disabled = busy;
    btnRefreshLobbies.disabled = busy;
    for (const btn of roomListEl.querySelectorAll<HTMLButtonElement>('button')) {
      btn.disabled = busy;
    }
    byId<HTMLButtonElement>('btn-phone-join').disabled = busy;
    joinStatus.hidden = !busy;
    joinStatus.textContent = busy ? 'Connecting to the host phone…' : '';
  }

  function showPhoneCode() {
    roomCodeHeading.toggleAttribute('data-code', Boolean(phoneCode));
    roomCodeHeading.textContent = phoneCode || 'Phone lobby';
    phoneInstructions.textContent = phoneCode
      ? 'Friends on the same Wi-Fi can tap this lobby in Join Lobby, or use the code within 10 minutes.'
      : phoneCode === null
        ? phoneCodeProblem ?? 'Code unavailable. Retry online or use Offline QR on the same Wi-Fi.'
        : 'Getting a lobby code…';
    phoneAction.hidden = phoneCode === '';
    phoneAction.textContent = phoneCode ? 'Copy code' : 'New code';
    phoneShare.hidden = phoneQr.hidden = !phoneCode;
    const url = phoneCode ? inviteUrl(phoneCode, location.href) : '';
    if (phoneUrl !== url) {
      if (lanDialog.open) lanDialog.close();
      phoneUrl = url;
      phoneShare.textContent = typeof navigator.share === 'function' ? 'Share link' : 'Copy link';
      byId('phone-qr-image').innerHTML = url ? renderQrSvg(url) : '';
    }
  }

  function showPhoneQr() {
    if (phoneUrl && phoneCode) openQrDialog(phoneUrl, 'Join ' + phoneCode, INTERNET_PLAY
      ? 'Scan with your camera over Wi-Fi or mobile data.'
      : 'Connect to the same Wi-Fi, then scan with your camera.');
  }
  phoneQr.addEventListener('click', showPhoneQr);
  phoneShare.addEventListener('click', async () => {
    const url = phoneUrl;
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join my SUPCAR race', url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    if (phoneUrl === url) await copyLobbyLink(url, phoneShare, showPhoneQr);
  });

  phoneAction.addEventListener('click', async () => {
    if (!phoneCode) return net.requestPhoneCode();
    try {
      await navigator.clipboard.writeText(phoneCode);
      phoneAction.textContent = 'Copied!';
      setTimeout(() => { if (phoneCode) phoneAction.textContent = 'Copy code'; }, 1500);
    } catch {
      phoneInstructions.textContent = 'Read the six characters above to your friends.';
    }
  });

  function cancelPendingGuest() {
    if (net.mode === 'phone_guest' && !net.latestState) net.leaveSession();
    setJoining(false);
  }
  joinDialog.addEventListener('close', () => {
    stopPhoneLobbyPolling();
    joinHostAddress.hidden = true;
    cancelPendingGuest();
  });
  p2pDialog.addEventListener('close', () => {
    net.cancelOfflineInvite();
    p2pHostAddress.hidden = true;
    // An online scan hands the connection over to the code dialog.
    if (!joinDialog.open || !joinButton.disabled) cancelPendingGuest();
  });

  function joinLan(code: string) {
    clearTimeout(lanTimeout);
    pendingLan = null;
    setHostAddress(lanHostAddress());
    net.send({
      type: 'join_room', code, name: getDriverName(), color: selectedColor,
      carClass: selectedClass, cosmetics: garage.equipped,
    });
  }

  function joinByInvite(text: string) {
    if (net.latestState || joinButton.disabled) return;
    const invite = readInvite(text, location.href);
    showError('');
    externalLobby.hidden = true;
    if (!joinDialog.open) joinDialog.showModal();
    if (invite?.kind === 'offline') {
      if (!p2pDialog.open) openPhoneGuestDialog();
      void createGuestAnswer(invite.signal);
      return;
    }
    if (p2pDialog.open) p2pDialog.close();
    if (!invite) {
      showError('Enter a valid lobby code or use a SUPCAR invite.');
      return;
    }
    roomCodeInput.value = invite.code;
    if (invite.external || (invite.kind === 'phone' && net.serverAvailable)) {
      // A LAN server and the public pairing service use separate origins.
      externalLobby.href = invite.external ?? inviteUrl(invite.code, PUBLIC_GAME);
      externalLobby.textContent = 'Open lobby on ' + externalLobby.host;
      externalLobby.hidden = false;
    } else if (invite.kind === 'phone') {
      setHostAddress('');
      setJoining(true);
      net.joinPhoneCode(invite.code, getDriverName(), selectedColor, selectedClass, garage.equipped);
    } else if (net.serverAvailable) {
      joinLan(invite.code);
    } else if (location.hostname === 'aidistillery.dev') {
      showError('For a four-character code, open the local Wi-Fi host’s link. Phone codes have six characters.');
    } else {
      // The first LAN connection may still be opening when a camera opens the link.
      setHostAddress(lanHostAddress());
      setJoining(true);
      joinStatus.textContent = 'Connecting to the Wi-Fi lobby…';
      pendingLan = invite.code;
      lanTimeout = setTimeout(() => {
        setJoining(false);
        showError('Wi-Fi host unavailable. Connect to the same Wi-Fi and try again.');
      }, 6000);
    }
  }

  function followRoomLink() {
    const url = new URL(location.href);
    const code = roomParam(url);
    if (code === null) return;
    url.searchParams.delete('room');
    if (new URLSearchParams(url.hash.slice(1)).has('room')) url.hash = '';
    history.replaceState(history.state, '', url.href);
    // Only short lobby codes can start a join on page load.
    if (!net.latestState && !p2pDialog.open) joinByInvite(/^[A-Z0-9]{4,6}$/.test(code) ? code : '');
  }

  function getDriverName(): string {
    return nameInput.value.trim().slice(0, 14).toUpperCase() || 'RACER';
  }

  function renderRoomList(rooms: RoomSummary[]): void {
    roomListEl.innerHTML = '';
    if (rooms.length === 0) {
      const li = document.createElement('li');
      li.className = 'room-empty';
      li.innerHTML = net.serverAvailable
        ? 'No open lobbies yet. Tap <strong>Host Lobby</strong> on the home screen to create one.'
        : 'No open lobbies on this Wi-Fi yet. Tap <strong>Host Lobby</strong> on one phone, or enter a code below.';
      roomListEl.appendChild(li);
      return;
    }

    for (const r of rooms) {
      const li = document.createElement('li');
      li.className = 'room-item';
      const info = document.createElement('div');
      const trackName = TRACKS[r.trackId]?.name ?? 'Iron Crossing';
      const modeName = GAME_MODES[r.mode]?.shortLabel ?? 'RACE';
      const phaseLabel = r.phase === 'lobby' ? 'Waiting in Lobby' : r.phase === 'racing' ? 'Live' : r.phase;
      info.innerHTML = `<strong>LOBBY ${r.code}</strong> · ${escapeText(r.hostName)}<br><small style="color:var(--muted)">${modeName} · ${trackName} · ${r.humanCount} player${r.humanCount === 1 ? '' : 's'} (${r.totalCars}/${r.maxPlayers}) · ${phaseLabel}</small>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--accent btn--sm';
      btn.disabled = joinButton.disabled;
      btn.textContent = r.phase === 'lobby' ? 'Join Lobby' : 'Join Match';
      btn.addEventListener('click', () => {
        sound.unlock();
        if (net.serverAvailable) {
          joinLan(r.code);
        } else {
          joinByInvite(r.code);
        }
      });
      li.append(info, btn);
      roomListEl.appendChild(li);
    }
  }

  function syncScreens(state: GameState | null): void {
    if (!state) {
      input.releaseInputs();
      lastRenderedPhase = null;
      homeOverlay.hidden = false;
      roomOverlay.hidden = true;
      hudOverlay.hidden = true;
      resultsOverlay.hidden = true;
      touchControlsEl.hidden = true;
      sound.updateEngine(0, false, false, false);
      sound.music.stop();
      return;
    }

    if (state.phase !== 'lobby' && !roomOverlay.hidden && lanDialog.open) lanDialog.close();
    lastRenderedPhase = state.phase;
    byId('btn-pause-invite').hidden = net.mode === 'phone_guest';
    homeOverlay.hidden = true;
    roomOverlay.hidden = state.phase !== 'lobby';
    hudOverlay.hidden = state.phase !== 'countdown' && state.phase !== 'racing';
    resultsOverlay.hidden = state.phase !== 'finished';
    if (hudOverlay.hidden) {
      input.releaseInputs();
      touchControlsEl.hidden = true;
    } else {
      fitRaceHud();
    }

    if (state.phase === 'lobby') {
      if (pauseDialog.open) pauseDialog.close();
      const isHost = state.hostId === net.playerId;
      if (isHost && (state.config.mode !== selectedMode || state.config.trackId !== selectedTrack || state.config.weather !== selectedWeather)) {
        selectedMode = state.config.mode;
        selectedTrack = state.config.trackId;
        selectedWeather = state.config.weather;
        syncTrackPickerUI();
        syncModeUI();
      }
      const myCar = state.cars.find((c) => c.id === net.playerId);
      const humans = state.cars.filter((c) => !c.isBot);
      const readyHumans = humans.filter((c) => c.connected && c.ready).length;

      roomModeLabel.textContent =
        net.mode === 'phone_host'
          ? 'Phone lobby · Host'
          : net.mode === 'phone_guest'
            ? (hostAddress ? `Connected to ${hostAddress}` : 'Connected to host')
            : `LOCAL WI-FI · ${lanHostAddress()}`;
      phoneInvite.hidden = net.mode !== 'phone_host';
      if (phoneInvite.hidden) byId('phone-details').hidden = byId('phone-alert').hidden = true;
      if (net.mode === 'phone_host') showPhoneCode();
      else {
        roomCodeHeading.removeAttribute('data-code');
        roomCodeHeading.textContent = net.mode === 'ws' ? `LOBBY ${state.roomCode}` : 'Phone lobby';
      }

      // Show inline scannable Wi-Fi QR right inside LAN lobbies so friends join immediately
      if (net.mode === 'ws') {
        const baseUrl = lanInfo?.primaryUrl || window.location.origin;
        const joinUrl = inviteUrl(state.roomCode, baseUrl);
        lobbyQrCard.hidden = false;
        if (lobbyJoinUrl.textContent !== joinUrl) {
          lobbyJoinUrl.textContent = joinUrl;
          lobbyInlineQr.innerHTML = renderQrSvg(joinUrl);
        }
      } else {
        lobbyQrCard.hidden = true;
      }

      hostControls.hidden = !isHost;
      btnStartMatch.hidden = !isHost;
      guestWaitHint.hidden = isHost;
      btnLobbyInvite.hidden = net.mode !== 'phone_host';

      // Ready button + live summary
      const amReady = Boolean(myCar?.ready);
      btnToggleReady.textContent = amReady ? 'Ready ✓' : 'Ready Up';
      btnToggleReady.classList.toggle('btn--ready', amReady);
      btnToggleReady.classList.toggle('btn--secondary', !amReady);
      readySummary.textContent = `${readyHumans}/${humans.length} Ready`;
      updateStartButton();

      // Sync in-lobby car class buttons
      const activeClass = myCar?.carClass ?? selectedClass;
      for (const b of lobbyClassPicker.querySelectorAll<HTMLButtonElement>('[data-lobby-class]')) {
        b.classList.toggle('is-active', b.dataset.lobbyClass === activeClass);
      }

      for (const b of modeSelector.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
        b.classList.toggle('is-active', b.dataset.mode === state.config.mode);
      }
      for (const b of trackSelector.querySelectorAll<HTMLButtonElement>('[data-track]')) {
        b.classList.toggle('is-active', b.dataset.track === state.config.trackId);
        const id = b.dataset.track as TrackId;
        b.disabled = trackForMode(state.config.mode, id) !== id;
      }
      for (const b of weatherSelector.querySelectorAll<HTMLButtonElement>('[data-weather]')) {
        b.classList.toggle('is-active', b.dataset.weather === state.config.weather);
      }
      lapsGroup.hidden = state.config.mode !== 'race';
      const targetLaps = state.config.laps ?? DEFAULT_LAPS;
      for (const b of lapsSelector.querySelectorAll<HTMLButtonElement>('[data-laps]')) {
        b.classList.toggle('is-active', Number(b.dataset.laps) === targetLaps);
      }
      botCountRange.value = String(state.config.botCount);
      botCountVal.textContent = String(state.config.botCount);

      rosterCount.textContent = String(state.cars.length);
      rosterList.innerHTML = '';
      for (const c of state.cars) {
        const li = document.createElement('li');
        li.className = 'roster-item';
        const classShort = CAR_CLASSES[c.carClass]?.label.toUpperCase() ?? 'RALLY';
        const roleTag = c.isBot ? `BOT · ${classShort}` : c.id === state.hostId ? `HOST · ${classShort}` : classShort;
        const readyHtml = c.isBot
          ? ''
          : !c.connected
            ? '<span class="ready-badge">RECONNECTING</span>'
            : `<span class="ready-badge${c.ready ? ' ready-badge--on' : ''}">${c.ready ? 'READY' : 'WAITING'}</span>`;
        li.innerHTML = `<span><span class="car-dot" style="background:${carPaint(c.color)}"></span><strong>${escapeText(c.name)}</strong> <span class="mono-tag">${roleTag}</span></span>${readyHtml}`;
        rosterList.appendChild(li);
      }
    } else if (state.phase === 'finished') {
      if (pauseDialog.open) pauseDialog.close();
      sound.updateEngine(0, false, false, false);
      sound.music.stop();
      const sorted = rankCars(state);
      const winner = sorted[0];
      const targetLaps = state.config.laps ?? DEFAULT_LAPS;
      const modeMeta = GAME_MODES[state.config.mode];
      resultsEyebrow.textContent = `${modeMeta.label.toUpperCase()} FINISHED`;

      if (state.config.mode === 'boss_raid') {
        winnerHeading.textContent = state.coopVictory
          ? 'CO-OP VICTORY! WAR RIG DESTROYED'
          : 'DEFEAT · WAR RIG ESCAPED';
      } else if (state.config.mode === 'race') {
        winnerHeading.textContent = winner ? `${winner.name} WINS!` : 'MATCH OVER';
      } else {
        winnerHeading.textContent = winner ? `${winner.name} WINS (${winner.score} PTS)` : 'MATCH OVER';
      }

      // Award persistent Garage XP & Scrap once per finished match!
      const reward = rewards.collect(state, net.playerId);
      if (reward) {
        resultsXpBanner.hidden = false;
        resultsXpBanner.textContent = `+${reward.xpEarned} XP · +${reward.scrapEarned} SCRAP earned! (Level ${getGarageLevel(garage.xp)})`;
        syncGarageUI();
      }

      // Roast Podium Superlative Awards!
      awardsGrid.innerHTML = '';
      for (const aw of state.awards ?? []) {
        const card = document.createElement('div');
        card.className = 'award-card';
        card.innerHTML = `<span class="award-title">${escapeText(aw.icon)} ${escapeText(aw.title)}</span><span class="award-winner" style="color:${carPaint(aw.winnerColor)}">${escapeText(aw.winnerName)}</span><span class="award-detail">${escapeText(aw.detail)}</span>`;
        awardsGrid.appendChild(card);
      }

      btnRematch.hidden = false;
      resultsList.innerHTML = '';
      sorted.forEach((c, idx) => {
        const li = document.createElement('li');
        li.className = 'result-row';
        const extra =
          state.config.mode === 'race'
            ? `${Math.min(targetLaps, Math.max(0, c.lap - 1))}/${targetLaps}L`
            : state.config.mode === 'boss_raid'
              ? `${Math.round(c.stats.bossDamage)} boss dmg`
              : `${c.kills} KO`;
        li.innerHTML = `<span>#${idx + 1} <span class="car-dot" style="background:${carPaint(c.color)}"></span><strong>${escapeText(c.name)}</strong></span><span><strong>${escapeText(c.score)} pts</strong> · ${escapeText(c.kills)} wrecks · ${escapeText(extra)}</span>`;
        resultsList.appendChild(li);
      });
    }
  }

  function handleStateEvents(state: GameState, newEvents: GameEvent[]): void {
    const localCar = state.cars.find((c) => c.id === net.playerId);

    for (const ev of newEvents) {
      renderer.spawnEventEffects(ev, net.playerId);

      const dist = localCar ? Math.hypot(ev.x - localCar.x, ev.y - localCar.y) : 300;
      const distRatio = Math.min(1, dist / 950);
      const pan = localCar ? Math.max(-0.85, Math.min(0.85, (ev.x - localCar.x) / 620)) : 0;

      if (ev.type === 'hit' && ev.targetId) {
        feel.triggerHitFlash(ev.targetId, 0.08);
      }

      if (ev.type === 'supersonic_demo') {
        const proximity = Math.max(0, 1 - dist / 850);
        feel.addActionHeat(0.7 * proximity);
        if (ev.actorId === net.playerId || ev.targetId === net.playerId || dist < 460) {
          feel.triggerImpact('supersonic_demo');
          sound.music.duck();
        }
        if (ev.label) feel.pushAnnounce(ev.label, '#00f5d4');
      } else if (ev.type === 'explosion' || ev.type === 'wreck' || ev.type === 'boss_defeated') {
        const proximity = Math.max(0, 1 - dist / 750);
        feel.addActionHeat(0.45 * proximity);
        if (
          (ev.type === 'wreck' || ev.type === 'boss_defeated') &&
          (ev.actorId === net.playerId || ev.targetId === net.playerId || dist < 380)
        ) {
          feel.triggerImpact('wreck');
          sound.music.duck();
        }
        if (ev.targetId) feel.triggerHitFlash(ev.targetId, 0.12);
      } else if (ev.type === 'hit' && (ev.targetId === net.playerId || ev.actorId === net.playerId)) {
        feel.addActionHeat(0.22);
        if ((ev.value ?? 0) >= 20) feel.triggerImpact('heavy_hit');
      } else if (ev.type === 'melee_cleave' || ev.type === 'scythe_grind') {
        if (ev.targetId) feel.triggerHitFlash(ev.targetId, 0.1);
        if (ev.actorId === net.playerId || ev.targetId === net.playerId) {
          feel.triggerImpact('heavy_hit');
          feel.addActionHeat(0.3);
        }
      } else if (ev.type === 'jump' && ev.actorId === net.playerId) {
        feel.addActionHeat(0.25);
      } else if (ev.type === 'announce' && ev.label) {
        feel.pushAnnounce(
          ev.label,
          ev.label.includes('BLUE SHELL') ? '#38bdf8' : ev.label.includes('SUPERSONIC') ? '#00f5d4' : '#ffd60a'
        );
      }

      // Only play distant non-critical sounds lightly
      if (ev.type === 'mg_fire' && ev.actorId !== net.playerId && dist > 420) {
        continue;
      }
      if (
        (ev.type === 'checkpoint' || ev.type === 'lap' || ev.type === 'pickup') &&
        ev.actorId !== net.playerId
      ) {
        continue;
      }
      if (ev.type === 'train_horn') {
        showWorldBanner('TRAIN CROSSING! USE JUMP RAMP!', '#ff3b30');
      } else if (ev.type === 'drawbridge_alarm') {
        showWorldBanner('DRAWBRIDGE OPENING! TAKE STUNT BYPASS!', '#ff9f0a');
      } else if (ev.type === 'supply_drop') {
        showWorldBanner('GOLD SUPPLY DROP INCOMING!', '#ffd60a');
      } else if (ev.type === 'overdrive') {
        showWorldBanner('OVERDRIVE! 2X BOUNTY & PICKUPS!', '#ff3b30');
      } else if (ev.type === 'sudden_death') {
        showWorldBanner('1-HP SUDDEN DEATH OVERTIME!', '#ff3b30');
      } else if (ev.type === 'boss_plate_break') {
        showWorldBanner('WAR RIG ARMOR SHATTERED!', '#ff9f0a');
      }
      sound.playEvent(ev.type, distRatio, ev.label, ev.value, pan);
    }

    if (state.phase === 'countdown') {
      const n = Math.ceil(state.phaseTimer);
      countdownBanner.hidden = false;
      countdownBanner.textContent = n > 0 ? String(n) : 'GO!';
      if (n !== lastCountdownNum) {
        lastCountdownNum = n;
        sound.playCountdown(n <= 0);
      }
    } else if (state.phase === 'racing' && state.time > 0 && lastCountdownNum !== 0) {
      lastCountdownNum = 0;
      countdownBanner.hidden = false;
      countdownBanner.textContent = 'GO!';
      sound.playCountdown(true);
      setTimeout(() => {
        countdownBanner.hidden = true;
      }, 650);
    } else if (state.phase !== 'racing') {
      countdownBanner.hidden = true;
    }
  }

  function updateHud(state: GameState): void {
    const localCar = state.cars.find((c) => c.id === net.playerId);
    if (!localCar) return;

    const sorted = rankCars(state);
    const rank = sorted.findIndex((c) => c.id === localCar.id) + 1;

    const targetLaps = state.config.laps ?? DEFAULT_LAPS;
    setText(hudRank, String(rank));
    setText(hudField, ` / ${state.cars.length}`);
    setText(hudScore, String(localCar.score));
    setText(hudTimer, formatTimer(state.phaseTimer));

    if (state.config.mode === 'race') {
      setText(hudLapLabel, 'LAP');
      setText(hudLap, `${Math.min(localCar.lap, targetLaps)}/${targetLaps}`);
    } else if (state.config.mode === 'leash') {
      setText(hudLapLabel, 'WINS');
      setText(hudLap, localCar.eliminated ? 'OUT' : `${localCar.roundWins}/4`);
    } else if (state.config.mode === 'boss_raid') {
      setText(hudLapLabel, 'BOSS');
      setText(hudLap, `PH ${state.boss?.phase ?? 1}`);
    } else if (state.config.mode === 'sumo') {
      setText(hudLapLabel, 'RND');
      setText(hudLap, `${state.arenaRound}/4`);
    } else if (state.config.mode === 'bomb_tag') {
      setText(hudLapLabel, 'BOMB');
      setText(hudLap, `${Math.ceil(state.bombTimer)}s`);
    } else {
      setText(hudLapLabel, 'MODE');
      setText(hudLap, localCar.hasCrown ? '👑 YOU' : 'CROWN');
    }

    // Boss Raid top HP bar
    if (state.config.mode === 'boss_raid' && state.boss?.alive) {
      bossHudBar.hidden = false;
      const pct = Math.max(0, Math.round((state.boss.hp / Math.max(1, state.boss.maxHp)) * 100));
      setText(bossHudTitle, `WAR RIG · PHASE ${state.boss.phase} · LAP ${state.boss.lapsDone + 1}/${state.boss.maxLaps}`);
      setText(bossHudHp, `${pct}%`);
      bossHudFill.style.width = `${pct}%`;
    } else {
      bossHudBar.hidden = true;
    }

    setText(hudHpLabel, state.config.mode === 'sumo' ? 'DMG %' : 'HULL');
    const hpPct =
      state.config.mode === 'sumo'
        ? Math.min(100, (localCar.knockbackPct / 250) * 100)
        : Math.max(0, Math.min(100, (localCar.hp / localCar.maxHp) * 100));
    hudHpFill.style.width = `${hpPct}%`;
    hudHpFill.style.background =
      state.config.mode === 'sumo'
        ? localCar.knockbackPct > 120
          ? '#ff3b30'
          : '#ffd60a'
        : hpPct > 50
          ? 'var(--text)'
          : hpPct > 25
            ? '#ffd60a'
            : '#ff3b30';
    hudNitroFill.style.width = `${Math.max(0, Math.min(100, localCar.nitro))}%`;

    const lockProgress = localCar.mgTargetId ? Math.min(1, localCar.mgLockTime / MG_LOCK_DELAY) : 0;
    hudMgStatus.classList.remove('is-locked', 'is-repairing', 'is-damaged');
    let showStatus = true;
    if (!localCar.alive) {
      setText(hudMgStatus, localCar.eliminated ? 'OUT THIS ROUND' : `RESPAWN IN ${localCar.respawnTimer.toFixed(1)}s`);
      hudMgStatus.classList.add('is-damaged');
    } else if (localCar.launchVz > 0 && localCar.nitro >= RECOVERY_NITRO_COST) {
      const button = input.gamepadName || !touchControlsEl.hidden ? 'NITRO' : 'SHIFT';
      setText(hudMgStatus, `TAP ${button} TO RECOVER`);
      hudMgStatus.classList.add('is-locked');
    } else if (localCar.incomingMissileDist > 0) {
      setText(hudMgStatus, 'MISSILE! TAP NITRO -> FLARE!');
      hudMgStatus.classList.add('is-locked');
    } else if (localCar.repairing) {
      setText(hudMgStatus, localCar.inRepairBay
        ? `PIT BAY REPAIR ${Math.round(hpPct)}%`
        : `REPAIRING ${Math.round(hpPct)}%`);
      hudMgStatus.classList.add('is-repairing');
    } else if (localCar.supersonic) {
      setText(hudMgStatus, 'SUPERSONIC DEMO ARMED!');
      hudMgStatus.classList.add('is-locked');
    } else if (localCar.slingshotTimer > 0) {
      setText(hudMgStatus, 'SLINGSHOT TURBO!');
      hudMgStatus.classList.add('is-repairing');
    } else if (lockProgress >= 1) {
      setText(hudMgStatus, 'AUTO-MG FIRING!');
      hudMgStatus.classList.add('is-locked');
    } else if (lockProgress > 0) {
      setText(hudMgStatus, `AIM LOCKING ${Math.round(lockProgress * 100)}%`);
    } else if (state.suddenDeath) {
      setText(hudMgStatus, '1-HP SUDDEN DEATH!');
      hudMgStatus.classList.add('is-locked');
    } else if (state.overdriveActive) {
      setText(hudMgStatus, 'OVERDRIVE · 2X BOUNTY');
      hudMgStatus.classList.add('is-damaged');
    } else if (hpPct < 58 && localCar.alive && state.config.mode !== 'sumo') {
      setText(hudMgStatus, 'DAMAGED · STOP TO REPAIR');
      hudMgStatus.classList.add('is-damaged');
    } else {
      const road = queryTrackPoint(TRACKS[state.config.trackId], localCar.x, localCar.y);
      const surface = snowCover(road.material, state.weather === 'snow', !road.isOnRoad);
      const hint = surface === 'ice' ? 'ICE · BRAKE EARLY' : surface === 'powder' ? 'DEEP SNOW' :
        surface === 'ford' ? 'SHALLOW FORD' : state.weather === 'rain' ? 'RAIN · WATCH PUDDLES' :
        surface !== 'asphalt' && surface !== 'concrete' ? SURFACES[surface].label.toUpperCase() : '';
      showStatus = localCar.z <= 1 && !!hint;
      if (showStatus) setText(hudMgStatus, hint);
    }
    if (hudMgStatus.hidden === showStatus) hudMgStatus.hidden = !showStatus;

    const fl = weaponLabel(localCar.weapon, localCar.weaponAmmo);
    setText(fireBtnLabel, fl.main);
    setText(fireBtnSub, fl.sub);
    // The touch fire button already shows the equipped item and ammo.
    hudWeapon.hidden = !touchControlsEl.hidden || !localCar.weapon || !localCar.alive;
    if (!hudWeapon.hidden && localCar.weapon) {
      const [label, ammo] = fl.main.split(' ×');
      setText(weaponName, label);
      setText(weaponAmmo, ammo ? '×' + ammo : fl.sub);
      hudWeapon.title = (input.gamepadName ? 'A' : 'Space') + ' to fire';
      const glyph = weaponIcons[localCar.weapon];
      if (weaponGlyph.getAttribute('d') !== glyph) weaponGlyph.setAttribute('d', glyph);
    }

    const count = Math.min(4, state.killFeed.length);
    while (killFeedEl.childElementCount > count) killFeedEl.lastElementChild!.remove();
    for (let i = 0; i < count; i++) {
      const item = state.killFeed[i];
      const li = (killFeedEl.children.item(i) as HTMLLIElement | null)
        ?? killFeedEl.appendChild(document.createElement('li'));
      setText(li, item.text);
      li.style.borderLeftColor = item.color;
    }
  }

  // --- BUTTON HANDLERS ---

  byId('btn-create-lobby').addEventListener('click', () => {
    sound.unlock();
    showError('');
    const chosenTrack = selectedTrack;
    if (net.serverAvailable) {
      net.send({
        type: 'create_room',
        name: getDriverName(),
        color: selectedColor,
        carClass: selectedClass,
        cosmetics: garage.equipped,
        mode: selectedMode,
        trackId: chosenTrack,
        weather: selectedWeather,
        botCount: 0,
        laps: DEFAULT_LAPS,
        isPublic: true,
      });
    } else {
      net.startPhoneHost({
        name: getDriverName(),
        color: selectedColor,
        carClass: selectedClass,
        cosmetics: garage.equipped,
        config: {
          trackId: chosenTrack,
          mode: selectedMode,
          weather: selectedWeather,
          botCount: 0,
          laps: DEFAULT_LAPS,
          isPublic: true,
        },
        startImmediately: false,
      });
    }
  });

  // Instant Solo / Quick Play: jumps right into 3-2-1 countdown vs bots in the chosen mode & track!
  byId('btn-quick-play').addEventListener('click', () => {
    sound.unlock();
    showError('');
    const chosenTrack = selectedTrack;
    if (net.serverAvailable && selectedMode === 'race' && chosenTrack === 'amiga_circuit' && selectedWeather === 'dynamic') {
      net.send({
        type: 'join_quick',
        name: getDriverName(),
        color: selectedColor,
        carClass: selectedClass,
        cosmetics: garage.equipped,
      });
    } else {
      net.startPhoneHost({
        name: getDriverName(),
        color: selectedColor,
        carClass: selectedClass,
        cosmetics: garage.equipped,
        config: {
          trackId: chosenTrack,
          mode: selectedMode,
          weather: selectedWeather,
          botCount: 5,
          laps: DEFAULT_LAPS,
          isPublic: true,
        },
        startImmediately: true,
      });
    }
  });

  byId('btn-phone-join').addEventListener('click', () => {
    sound.unlock();
    showError('');
    openPhoneGuestDialog();
  });

  roomCodeInput.addEventListener('input', () => { externalLobby.hidden = true; });
  roomCodeInput.addEventListener('paste', event => {
    const value = event.clipboardData?.getData('text')?.trim();
    if (!value || value.length <= 6) return;
    // The input limits typing to six characters. Read whole links before truncation.
    event.preventDefault();
    sound.unlock();
    joinByInvite(value);
  });
  byId<HTMLFormElement>('join-code-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sound.unlock();
    joinByInvite(roomCodeInput.value);
  });

  byId('btn-open-lan-qr').addEventListener('click', () => openLanQrDialog());

  // Room Lobby actions
  for (const b of lobbyClassPicker.querySelectorAll<HTMLButtonElement>('[data-lobby-class]')) {
    const preview = document.createElement('img');
    preview.alt = '';
    preview.loading = 'lazy';
    preview.src = `./assets/rally/${b.dataset.lobbyClass}.webp`;
    b.prepend(preview);
    b.addEventListener('click', () => {
      const carClass = b.dataset.lobbyClass as CarClassId;
      selectedClass = carClass;
      localStorage.setItem('supcar_class', carClass);
      syncClassUI();
      net.send({ type: 'update_player', carClass });
    });
  }

  btnToggleReady.addEventListener('click', () => {
    sound.unlock();
    net.send({ type: 'toggle_ready' });
  });

  const copyLanLink = byId<HTMLButtonElement>('btn-copy-lobby-url');
  copyLanLink.addEventListener('click', () => {
    void copyLobbyLink(lobbyJoinUrl.textContent || '', copyLanLink, () => openLanQrDialog(net.latestState?.roomCode));
  });

  byId('btn-lobby-qr-big').addEventListener('click', () => {
    openLanQrDialog(net.latestState?.roomCode);
  });

  for (const b of modeSelector.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
    b.addEventListener('click', () => {
      const mode = b.dataset.mode as GameModeId;
      selectedMode = mode;
      syncModeUI();
      syncTrackPickerUI();
      net.send({ type: 'update_config', mode });
    });
  }

  for (const b of trackSelector.querySelectorAll<HTMLButtonElement>('[data-track]')) {
    b.addEventListener('click', () => {
      const trackId = b.dataset.track as TrackId;
      net.send({ type: 'update_config', trackId });
    });
  }

  for (const b of weatherSelector.querySelectorAll<HTMLButtonElement>('[data-weather]')) {
    b.addEventListener('click', () => {
      const weather = b.dataset.weather as WeatherSetting;
      net.send({ type: 'update_config', weather });
    });
  }

  for (const b of lapsSelector.querySelectorAll<HTMLButtonElement>('[data-laps]')) {
    b.addEventListener('click', () => {
      const laps = Number(b.dataset.laps);
      net.send({ type: 'update_config', laps });
    });
  }

  botCountRange.addEventListener('input', () => {
    botCountVal.textContent = botCountRange.value;
    net.send({ type: 'update_config', botCount: Number(botCountRange.value) });
  });

  function updateStartButton() {
    joiningHint.hidden = !joiningPhones;
    const phones = joiningPhones === 1 ? '1 phone' : joiningPhones + ' phones';
    joiningHint.textContent = joiningPhones
      ? phones + ' still joining. ' + (confirmStart ? 'Starting now will leave them out.' : 'Wait for the player list to update.')
      : '';
    const humans = net.latestState?.cars.filter(c => !c.isBot).length ?? 0;
    btnStartMatch.textContent = confirmStart ? 'Start without ' + phones
      : humans > 1 ? 'Start Race (' + readySummary.textContent + ')' : 'Start Race';
  }

  btnStartMatch.addEventListener('click', () => {
    if (joiningPhones && !confirmStart) {
      confirmStart = true;
      updateStartButton();
      return;
    }
    confirmStart = false;
    sound.unlock();
    net.send({ type: 'start_match' });
  });

  btnLobbyInvite.addEventListener('click', () => {
    if (net.mode === 'phone_host') {
      void openPhoneHostInviteDialog();
    } else {
      openLanQrDialog(net.latestState?.roomCode);
    }
  });

  const leaveToMenu = () => {
    if (pauseDialog.open) pauseDialog.close();
    setHostAddress('');
    net.leaveSession();
    syncScreens(null);
  };

  const openPauseMenu = () => {
    btnPauseToLobby.hidden = net.latestState?.hostId !== net.playerId;
    if (!pauseDialog.open) {
      input.releaseInputs();
      pauseDialog.showModal();
    }
  };

  byId('btn-leave-lobby').addEventListener('click', leaveToMenu);
  byId('btn-cancel-reconnect').addEventListener('click', leaveToMenu);
  reconnectDialog.addEventListener('cancel', leaveToMenu);
  byId('btn-hud-leave').addEventListener('click', openPauseMenu);
  byId('btn-results-lobby').addEventListener('click', leaveToMenu);
  byId('btn-results-return-lobby').addEventListener('click', () => {
    sound.unlock();
    net.send({ type: 'return_to_lobby' });
  });

  btnPauseToLobby.addEventListener('click', () => {
    pauseDialog.close();
    sound.unlock();
    net.send({ type: 'return_to_lobby' });
  });
  byId('btn-pause-controls').addEventListener('click', () => {
    pauseDialog.close();
    controlsDialog.showModal();
  });
  byId('btn-pause-quit').addEventListener('click', leaveToMenu);

  byId('btn-results-honk').addEventListener('click', () => {
    sound.unlock();
    sound.playHorn(garage.equipped.horn);
  });

  btnRematch.addEventListener('click', () => {
    sound.unlock();
    renderer.clearEffects();
    lastCountdownNum = -1;
    if (net.mode === 'ws' && !net.serverAvailable) {
      net.startPhoneHost({
        name: getDriverName(),
        color: selectedColor,
        carClass: selectedClass,
        cosmetics: garage.equipped,
        config: {
          trackId: net.latestState?.config.trackId ?? 'amiga_circuit',
          mode: net.latestState?.config.mode ?? selectedMode,
          weather: net.latestState?.config.weather ?? 'dynamic',
          botCount: net.latestState?.config.botCount ?? 5,
          laps: net.latestState?.config.laps ?? DEFAULT_LAPS,
          isPublic: true,
        },
        startImmediately: true,
      });
      return;
    }
    net.send({
      type: 'rematch',
      name: getDriverName(),
      color: selectedColor,
      carClass: selectedClass,
      cosmetics: garage.equipped,
    });
  });

  byId('btn-home-controls').addEventListener('click', () => controlsDialog.showModal());
  byId('btn-hud-mute').addEventListener('click', toggleMute);
  byId('btn-home-mute').addEventListener('click', toggleMute);
  byId('btn-pause-invite').addEventListener('click', () => {
    pauseDialog.close();
    if (net.mode === 'phone_host') {
      void openPhoneHostInviteDialog();
    } else if (net.serverAvailable) {
      openLanQrDialog(net.latestState?.roomCode);
    }
  });

  // --- DIALOG HELPERS ---

  function openLanQrDialog(roomCode?: string): void {
    const baseUrl = lanInfo?.primaryUrl || window.location.origin;
    openQrDialog(roomCode ? inviteUrl(roomCode, baseUrl) : baseUrl,
      'Join on local Wi-Fi', 'Scan with a phone camera on the same Wi-Fi.');
  }

  function openQrDialog(url: string, title: string, hint: string): void {
    byId('lan-dialog-title').textContent = title;
    byId('lan-qr-hint').textContent = hint;
    lanUrlCode.textContent = url;
    lanQrBox.innerHTML = renderQrSvg(url);
    lanDialog.showModal();
  }

  async function copyLobbyLink(url: string, button: HTMLButtonElement, onFailure: () => void) {
    const label = button.textContent;
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = 'Copied!';
      setTimeout(() => { if (button.textContent === 'Copied!') button.textContent = label; }, 1500);
    } catch {
      onFailure();
    }
  }

  const copyQrLink = byId<HTMLButtonElement>('btn-copy-lan');
  copyQrLink.addEventListener('click', () => {
    void copyLobbyLink(lanUrlCode.textContent || '', copyQrLink, () => {
      const selection = window.getSelection();
      selection?.selectAllChildren(lanUrlCode);
      byId('lan-qr-hint').textContent = 'Copy the selected link or scan the QR with a phone camera.';
    });
  });

  async function openPhoneHostInviteDialog(): Promise<void> {
    p2pDialogTitle.textContent = 'Pair Nearby Phone (Host)';
    p2pHostFlow.hidden = false;
    p2pGuestFlow.hidden = true;
    currentOfferCode = '';
    setHostAddress('');
    p2pStatus.textContent = 'Preparing QR…';
    p2pOfferQr.innerHTML = '';
    btnScanAnswer.hidden = !isCameraQrScanSupported();
    p2pDialog.showModal();

    try {
      currentOfferCode = await net.createPhoneInviteCode();
      p2pOfferQr.innerHTML = renderQrSvg(currentOfferCode);
      p2pStatus.textContent = 'Waiting for a reply…';
    } catch (err) {
      p2pStatus.textContent = err instanceof Error ? err.message : 'Failed to create invite.';
    }
  }

  function openPhoneGuestDialog(): void {
    p2pDialogTitle.textContent = 'Join by invite';
    byId('scan-instructions').textContent = isCameraQrScanSupported()
      ? 'Scan or paste the host’s invite. For offline pairing, use the same Wi-Fi and show the host your reply.'
      : 'Open the link with your phone camera or paste the invite. Offline pairing needs the same Wi-Fi.';
    p2pHostFlow.hidden = true;
    p2pGuestFlow.hidden = false;
    p2pGuestStep2.hidden = true;
    setHostAddress('');
    p2pStatus.textContent = '';
    btnScanOffer.hidden = !isCameraQrScanSupported();
    p2pDialog.showModal();
  }

  async function shareOrCopy(text: string, label: string): Promise<void> {
    if (!text) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'SUPCAR offline pairing', text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      p2pStatus.textContent = `${label} copied! Send it via AirDrop, Quick Share, or Messages.`;
    } catch {
      p2pStatus.textContent = 'Scan the QR directly or allow clipboard access.';
    }
  }

  byId('btn-share-offer').addEventListener('click', () => void shareOrCopy(currentOfferCode, 'Invite'));
  byId('btn-share-answer').addEventListener('click', () => void shareOrCopy(currentAnswerCode, 'Reply'));

  async function pastePairing(receive: (data: string) => Promise<void>) {
    try {
      const data = (await navigator.clipboard.readText()).trim();
      if (!data) throw new Error();
      await receive(data);
    } catch {
      p2pStatus.textContent = 'Copy the shared invite or reply and allow clipboard access, or scan the QR.';
    }
  }

  byId('btn-accept-answer').addEventListener('click', () => void pastePairing(acceptHostAnswer));
  byId('btn-create-answer').addEventListener('click', () => void pastePairing(async data => {
    if (p2pDialog.open) joinByInvite(data);
  }));

  byId('btn-scan-answer').addEventListener('click', () => {
    hostScannerWrap.hidden = false;
    void scanner.start(
      hostScanVideo,
      (val) => {
        hostScannerWrap.hidden = true;
        void acceptHostAnswer(val);
      },
      (msg) => {
        hostScannerWrap.hidden = true;
        p2pStatus.textContent = msg;
      }
    );
  });

  const acceptHostAnswer = async (code: string) => {
    if (!code.trim()) return;
    p2pStatus.textContent = 'Linking phone over local Wi-Fi...';
    try {
      await net.acceptPhoneAnswerCode(code);
      p2pStatus.textContent = 'Connecting directly over Wi-Fi…';
    } catch (err) {
      p2pStatus.textContent = err instanceof Error ? err.message : 'Invalid reply code.';
    }
  };

  byId('btn-scan-offer').addEventListener('click', () => {
    guestScannerWrap.hidden = false;
    void scanner.start(
      guestScanVideo,
      (val) => {
        guestScannerWrap.hidden = true;
        joinByInvite(val);
      },
      (msg) => {
        guestScannerWrap.hidden = true;
        p2pStatus.textContent = msg;
      }
    );
  });

  const createGuestAnswer = async (inviteCode: string) => {
    if (!inviteCode.trim()) return;
    scanner.stop();
    guestScannerWrap.hidden = true;
    p2pGuestStep2.hidden = true;
    setHostAddress('');
    p2pStatus.textContent = 'Preparing local Wi-Fi reply...';
    try {
      currentAnswerCode = await net.joinPhoneHost(
        inviteCode,
        getDriverName(),
        selectedColor,
        selectedClass,
        garage.equipped
      );
      p2pAnswerQr.innerHTML = renderQrSvg(currentAnswerCode);
      p2pGuestStep2.hidden = false;
      p2pStatus.textContent = 'Waiting for the host…';
    } catch (err) {
      p2pStatus.textContent = err instanceof Error ? err.message : 'Invalid invite code.';
    }
  };

  window.addEventListener('hashchange', followRoomLink);
  followRoomLink();

  // --- MAIN 60FPS+ RENDER & INPUT LOOP ---
  let lastFrameMs = performance.now();
  let lastBackdropMs = 0;

  const tickFrame = (nowMs: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    const activeState = net.latestState;
    if (!activeState) {
      studio?.show(selectedClass, selectedColor, dt);
      requestAnimationFrame(tickFrame);
      return;
    }
    const isRacing = activeState.phase === 'racing';
    const playing = isRacing || activeState.phase === 'countdown';
    if (!playing) {
      // The lobby and results panels only need a slowly moving backdrop.
      if (nowMs - lastBackdropMs < 100) {
        requestAnimationFrame(tickFrame);
        return;
      }
      lastBackdropMs = nowMs;
    }
    renderer.resize(playing ? dt : 0);

    if (playing) {
      const currentCar =
        net.predictedCar ?? activeState.cars.find((c) => c.id === net.playerId);
      const playerInput = input.poll(isRacing, currentCar?.angle ?? 0, dt);
      net.predictLocalStep(playerInput, dt);

      // Check for button edges every frame. The transport throttles steering.
      net.send({ type: 'input', input: playerInput });
    }

    // Update anchored Direct Stick puck & tilt gauge visual feedback
    if (!touchControlsEl.hidden && input.mode === 'direct') {
      const px = input.touchVisual.dx * 38;
      const py = input.touchVisual.dy * 38;
      touchStickKnob.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px))`;
    }

    if (!touchControlsEl.hidden && input.mode === 'tilt') {
      const pct = 50 + input.touchVisual.tiltNormalized * 46;
      tiltIndicator.style.left = `${pct}%`;
    }

    feel.step(dt);

    const renderState = net.getInterpolatedState(nowMs);
    const focusCar = renderState?.cars.find((c) => c.id === net.playerId);

    if (renderState) {
      updateDynamicCamera(camera, renderState, focusCar, renderer.width, renderer.height, dt);
      const racingNow = renderState.phase === 'racing' && Boolean(focusCar?.alive);
      sound.updateEngine(
        focusCar?.speed ?? 0,
        Boolean(focusCar?.boosting),
        Boolean(focusCar?.drifting),
        racingNow
      );
      if (renderState.phase === 'racing') {
        sound.music.start();
        const closeRivals = focusCar
          ? renderState.cars.filter(
              (c) => c.id !== focusCar.id && c.alive && Math.hypot(c.x - focusCar.x, c.y - focusCar.y) < 380
            ).length
          : 0;
        const intensity = Math.min(1, feel.actionHeat * 0.65 + closeRivals * 0.25 + (focusCar?.boosting ? 0.25 : 0));
        sound.music.setIntensity(intensity, renderState.overdriveActive || renderState.suddenDeath);
      } else {
        sound.music.stop();
      }
      renderer.render(renderState, net.playerId, camera, dt, nowMs * 0.001, undefined, feel, !worldEventBanner.hidden);
    }
    requestAnimationFrame(tickFrame);
  };

  requestAnimationFrame(tickFrame);
}

bootstrap();
