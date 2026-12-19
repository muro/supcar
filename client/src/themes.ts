export type VisualStyleId = 'toybox' | 'ghibli' | 'cartoon' | 'cyberpunk' | 'rally70s';

export interface VisualStyleSpec {
  id: VisualStyleId;
  number: string;
  label: string;
  shortLabel: string;
  tagline: string;
  previewUrl: string;
  groundTexUrl: string;
  roadTexUrl: string;
  palette: {
    groundFallback: string;
    groundTint: string;
    shoulder: string;
    roadFallback: string;
    roadTint: string;
    roadEdgeGlow: string | null;
    asphaltLine: string;
    kerbA: string;
    kerbB: string;
    barrier: string;
    riverDeep: string;
    riverMid: string;
    treeShadow: string;
    treeOuter: string;
    treeMid: string;
    treeHighlight: string;
    rockBase: string;
    rockHighlight: string;
    outline: string;
    outlineWidth: number;
    bulletColor: string;
    explosionColors: string[];
    smokeColor: string;
    shadowOffset: [number, number];
    shadowAlpha: number;
    nightOverlayAlpha: number;
    headlightCones: boolean;
    glossySheen: boolean;
    cartoonBurstStars: boolean;
    filmGrainAlpha: number;
    vignetteColor: string;
    uiAccent: string;
  };
}

export const VISUAL_STYLES: Record<VisualStyleId, VisualStyleSpec> = {
  toybox: {
    id: 'toybox',
    number: '#04',
    label: 'Toybox Diorama',
    shortLabel: 'Toybox',
    tagline: 'Micro Machines wooden desk · glossy die-cast toys · macro tilt-shift',
    previewUrl: '/assets/previews/toybox.jpg',
    groundTexUrl: '/assets/themes/toybox_ground.jpg',
    roadTexUrl: '/assets/themes/toybox_road.jpg',
    palette: {
      groundFallback: '#b88652',
      groundTint: 'rgba(255, 226, 180, 0.08)',
      shoulder: '#d4b483',
      roadFallback: '#363b44',
      roadTint: 'rgba(20, 24, 32, 0.14)',
      roadEdgeGlow: null,
      asphaltLine: '#f8fafc',
      kerbA: '#ef4444',
      kerbB: '#ffffff',
      barrier: '#e2e8f0',
      riverDeep: '#0284c7',
      riverMid: '#38bdf8',
      treeShadow: 'rgba(60, 35, 10, 0.36)',
      treeOuter: '#15803d',
      treeMid: '#22c55e',
      treeHighlight: '#bbf7d0',
      rockBase: '#94a3b8',
      rockHighlight: '#f1f5f9',
      outline: '#1e293b',
      outlineWidth: 2.0,
      bulletColor: '#fde047',
      explosionColors: ['#ff3b30', '#ff9f0a', '#ffd60a', '#ffffff', '#f8fafc'],
      smokeColor: '#f1f5f9',
      shadowOffset: [7, 9],
      shadowAlpha: 0.42,
      nightOverlayAlpha: 0,
      headlightCones: false,
      glossySheen: true,
      cartoonBurstStars: false,
      filmGrainAlpha: 0,
      vignetteColor: 'rgba(42, 24, 8, 0.28)',
      uiAccent: '#ff9f0a',
    },
  },
  ghibli: {
    id: 'ghibli',
    number: '#07',
    label: 'Ghibli Gouache',
    shortLabel: 'Ghibli',
    tagline: 'Sunlit painted emerald countryside · terracotta roofs · puffy smoke',
    previewUrl: '/assets/previews/ghibli.jpg',
    groundTexUrl: '/assets/themes/ghibli_ground.jpg',
    roadTexUrl: '/assets/themes/ghibli_road.jpg',
    palette: {
      groundFallback: '#4e8a4c',
      groundTint: 'rgba(255, 245, 200, 0.08)',
      shoulder: '#c9a678',
      roadFallback: '#595854',
      roadTint: 'rgba(245, 232, 205, 0.08)',
      roadEdgeGlow: null,
      asphaltLine: '#fef3c7',
      kerbA: '#d9534f',
      kerbB: '#fef9e7',
      barrier: '#d6c7b2',
      riverDeep: '#0e7490',
      riverMid: '#22d3ee',
      treeShadow: 'rgba(22, 52, 28, 0.32)',
      treeOuter: '#2d6a4f',
      treeMid: '#52b788',
      treeHighlight: '#b7e4c7',
      rockBase: '#78716c',
      rockHighlight: '#d6d3d1',
      outline: '#2b2620',
      outlineWidth: 1.8,
      bulletColor: '#fef08a',
      explosionColors: ['#f97316', '#facc15', '#ef4444', '#fef3c7', '#ffffff'],
      smokeColor: '#fef9ef',
      shadowOffset: [6, 7],
      shadowAlpha: 0.3,
      nightOverlayAlpha: 0,
      headlightCones: false,
      glossySheen: false,
      cartoonBurstStars: false,
      filmGrainAlpha: 0.02,
      vignetteColor: 'rgba(26, 48, 28, 0.22)',
      uiAccent: '#52b788',
    },
  },
  cartoon: {
    id: 'cartoon',
    number: '#12',
    label: '1930s Cartoon',
    shortLabel: 'Cartoon',
    tagline: 'Cuphead vintage ink & gouache · bold outlines · burst stars · film grain',
    previewUrl: '/assets/previews/cartoon.jpg',
    groundTexUrl: '/assets/themes/cartoon_ground.jpg',
    roadTexUrl: '/assets/themes/cartoon_road.jpg',
    palette: {
      groundFallback: '#c2b98e',
      groundTint: 'rgba(255, 238, 196, 0.14)',
      shoulder: '#b89b6a',
      roadFallback: '#4a453f',
      roadTint: 'rgba(240, 224, 190, 0.1)',
      roadEdgeGlow: null,
      asphaltLine: '#fff8dc',
      kerbA: '#d62828',
      kerbB: '#fff8dc',
      barrier: '#f4e4c1',
      riverDeep: '#2a6f97',
      riverMid: '#61a5c2',
      treeShadow: 'rgba(26, 20, 14, 0.35)',
      treeOuter: '#3a5a40',
      treeMid: '#588157',
      treeHighlight: '#a3b18a',
      rockBase: '#8d8072',
      rockHighlight: '#e8dcc8',
      outline: '#1a1410',
      outlineWidth: 3.0,
      bulletColor: '#fffbeb',
      explosionColors: ['#e63946', '#f77f00', '#fcbf49', '#fff8dc'],
      smokeColor: '#fff8dc',
      shadowOffset: [5, 5],
      shadowAlpha: 0.36,
      nightOverlayAlpha: 0,
      headlightCones: false,
      glossySheen: false,
      cartoonBurstStars: true,
      filmGrainAlpha: 0.07,
      vignetteColor: 'rgba(48, 32, 14, 0.42)',
      uiAccent: '#fcbf49',
    },
  },
  cyberpunk: {
    id: 'cyberpunk',
    number: '#13',
    label: 'Akira Cyberpunk',
    shortLabel: 'Cyberpunk',
    tagline: 'Rain-slicked Neo-Tokyo night · neon edge glow · luminous headlight cones',
    previewUrl: '/assets/previews/cyberpunk.jpg',
    groundTexUrl: '/assets/themes/cyberpunk_ground.jpg',
    roadTexUrl: '/assets/themes/cyberpunk_road.jpg',
    palette: {
      groundFallback: '#0b0e18',
      groundTint: 'rgba(10, 14, 28, 0.35)',
      shoulder: '#1d1b30',
      roadFallback: '#121521',
      roadTint: 'rgba(8, 12, 24, 0.28)',
      roadEdgeGlow: '#ff2a85',
      asphaltLine: '#00f5d4',
      kerbA: '#ff2a85',
      kerbB: '#00f5d4',
      barrier: '#4f46e5',
      riverDeep: '#091833',
      riverMid: '#00d4ff',
      treeShadow: 'rgba(0, 0, 0, 0.55)',
      treeOuter: '#0f2942',
      treeMid: '#0e7490',
      treeHighlight: '#00f5d4',
      rockBase: '#1e293b',
      rockHighlight: '#6366f1',
      outline: '#00f5d4',
      outlineWidth: 2.0,
      bulletColor: '#ffea00',
      explosionColors: ['#ff2a85', '#ff9f0a', '#00f5d4', '#ffffff'],
      smokeColor: '#38bdf8',
      shadowOffset: [4, 5],
      shadowAlpha: 0.55,
      nightOverlayAlpha: 0.24,
      headlightCones: true,
      glossySheen: true,
      cartoonBurstStars: false,
      filmGrainAlpha: 0.02,
      vignetteColor: 'rgba(8, 4, 22, 0.48)',
      uiAccent: '#ff2a85',
    },
  },
  rally70s: {
    id: 'rally70s',
    number: '#19',
    label: '70s Rally Film',
    shortLabel: '70s Rally',
    tagline: 'Sun-bleached 35mm Kodak grain · mustard & pine · dusty European tarmac',
    previewUrl: '/assets/previews/rally70s.jpg',
    groundTexUrl: '/assets/themes/rally70s_ground.jpg',
    roadTexUrl: '/assets/themes/rally70s_road.jpg',
    palette: {
      groundFallback: '#596342',
      groundTint: 'rgba(235, 198, 130, 0.14)',
      shoulder: '#9c7c54',
      roadFallback: '#3c3a37',
      roadTint: 'rgba(218, 185, 132, 0.12)',
      roadEdgeGlow: null,
      asphaltLine: '#f5deb3',
      kerbA: '#d95d39',
      kerbB: '#f2e8cf',
      barrier: '#c9b79c',
      riverDeep: '#2b5968',
      riverMid: '#5c9ead',
      treeShadow: 'rgba(38, 32, 18, 0.36)',
      treeOuter: '#2d472c',
      treeMid: '#4f6d3a',
      treeHighlight: '#90a955',
      rockBase: '#7c7265',
      rockHighlight: '#c4b8a6',
      outline: '#241e18',
      outlineWidth: 2.0,
      bulletColor: '#ffe066',
      explosionColors: ['#e85d04', '#f48c06', '#faa307', '#fff3b0'],
      smokeColor: '#e9d8a6',
      shadowOffset: [6, 7],
      shadowAlpha: 0.38,
      nightOverlayAlpha: 0,
      headlightCones: false,
      glossySheen: false,
      cartoonBurstStars: false,
      filmGrainAlpha: 0.06,
      vignetteColor: 'rgba(46, 28, 12, 0.38)',
      uiAccent: '#f48c06',
    },
  },
};

export const VISUAL_STYLE_LIST: VisualStyleSpec[] = [
  VISUAL_STYLES.toybox,
  VISUAL_STYLES.ghibli,
  VISUAL_STYLES.cartoon,
  VISUAL_STYLES.cyberpunk,
  VISUAL_STYLES.rally70s,
];

const STYLE_STORAGE_KEY = 'supcar_visual_style_v1';

export function loadSavedStyle(): VisualStyleId {
  try {
    const raw = localStorage.getItem(STYLE_STORAGE_KEY) as VisualStyleId | null;
    if (raw && VISUAL_STYLES[raw]) return raw;
  } catch {
    // ignore
  }
  return 'toybox';
}

export function saveVisualStyle(id: VisualStyleId): void {
  try {
    localStorage.setItem(STYLE_STORAGE_KEY, id);
  } catch {
    // ignore
  }
}

export interface LoadedStyleTextures {
  ground: HTMLImageElement | null;
  road: HTMLImageElement | null;
  ready: boolean;
}

export class StyleTextureBank {
  private cache = new Map<VisualStyleId, LoadedStyleTextures>();
  private onLoaded?: (styleId: VisualStyleId) => void;

  constructor(onLoaded?: (styleId: VisualStyleId) => void) {
    this.onLoaded = onLoaded;
  }

  getTextures(styleId: VisualStyleId): LoadedStyleTextures {
    let entry = this.cache.get(styleId);
    if (entry) return entry;

    entry = { ground: null, road: null, ready: false };
    this.cache.set(styleId, entry);
    if (typeof Image === 'undefined') return entry;

    const spec = VISUAL_STYLES[styleId];
    let pending = 2;
    const done = () => {
      pending -= 1;
      if (pending <= 0 && entry) {
        entry.ready = true;
        this.onLoaded?.(styleId);
      }
    };

    const gImg = new Image();
    gImg.onload = () => {
      if (entry) entry.ground = gImg;
      done();
    };
    gImg.onerror = () => done();
    gImg.src = spec.groundTexUrl;

    const rImg = new Image();
    rImg.onload = () => {
      if (entry) entry.road = rImg;
      done();
    };
    rImg.onerror = () => done();
    rImg.src = spec.roadTexUrl;

    return entry;
  }
}
