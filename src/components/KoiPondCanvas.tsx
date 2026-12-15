import { useEffect, useRef } from "react";
import type { Theme } from "./ThemeToggle";
import {
  POND_EVENTS,
  emitLanternsUpdated,
  type LanternInfo,
  type ShockwaveDetail,
  type StoneSurfaceDetail,
} from "../pondEvents";

const PAL = {
  dark: {
    bgTop: "#040a11",
    bgMid: "#02060b",
    bgBottom: "#000000",
    koi: ["#FF4D00", "#F8FAFC", "#FFB800"],
    eye: "#F8FAFC",
    bed: "#16232F",
    shadow: "#14212E",
    rock: "#2C4156",
    weed: "#2C6B52",
    moss: "#285943",
    grass: "#3D8262",
    grassTip: "#6BB38E",
    pad: "#214E3A",
    padRim: "#397A5C",
    lotus: "#F4A261",
    bamboo: "#2E5B44",
    bambooNode: "#4A8566",
    lanternStone: "#4E5863",
    lanternGlow: "#FFB347",
    waterDim: "#1A2736",
    waterMid: "#3B5A78",
    glintBright: "#E4F2FF",
    glintSoft: "#8DB4DA",
    food: "#FFB800",
  },
  light: {
    bgTop: "#B2DAE8",
    bgMid: "#8EC2D6",
    bgBottom: "#5D96AF",
    koi: ["#FF451A", "#FFFFFF", "#FFB703"],
    eye: "#181B20",
    bed: "#6A9FB6",
    shadow: "#2F5F75",
    rock: "#5B8CA3",
    weed: "#2E7A5C",
    moss: "#3A7D5C",
    grass: "#2D6A4F",
    grassTip: "#529978",
    pad: "#2E7052",
    padRim: "#489974",
    lotus: "#E76F51",
    bamboo: "#2D6A4F",
    bambooNode: "#40916C",
    lanternStone: "#7A766C",
    lanternGlow: "#F48C06",
    waterDim: "#8FBDCF",
    waterMid: "#CFE8F2",
    glintBright: "#FFFFFF",
    glintSoft: "#EAF6FB",
    food: "#FF451A",
  },
};

const RAMP = " .:-=+*#%@";
const W = [3.6, 5.0, 5.8, 5.7, 5.0, 4.1, 3.1, 2.3, 1.6, 1.15, 0.9];
const N = W.length;
const OVERSCAN = 200;

// 4096-entry branchless trig lookup table for inner water-grid shader
const LUT_BITS = 12;
const LUT_SIZE = 1 << LUT_BITS;
const LUT_MASK = LUT_SIZE - 1;
const TWO_PI = Math.PI * 2;
const RAD_TO_LUT = LUT_SIZE / TWO_PI;
const SIN_LUT = new Float32Array(LUT_SIZE);
for (let i = 0; i < LUT_SIZE; i++) {
  SIN_LUT[i] = Math.sin((i / LUT_SIZE) * TWO_PI);
}
const fastSin = (rad: number) => SIN_LUT[((rad * RAD_TO_LUT) | 0) & LUT_MASK];

const ATLAS_CHARS = [
  "#",
  "=",
  ":",
  ".",
  "^",
  "(",
  ")",
  "o",
  "m",
  "'",
  "/",
  "\\",
  "|",
  "~",
  "*",
  "@",
  "+",
  "-",
  "{",
  "}",
  "[",
  "]",
  "_",
] as const;

const ATLAS_CHAR_INDEX = new Map<string, number>(
  ATLAS_CHARS.map((ch, idx) => [ch, idx])
);

const ATLAS_COLOR_KEYS = [
  "rock",
  "weed",
  "moss",
  "grass",
  "grassTip",
  "pad",
  "padRim",
  "lotus",
  "bamboo",
  "bambooNode",
  "lanternStone",
  "lanternGlow",
  "food",
  "waterMid",
  "glintSoft",
  "glintBright",
  "eye",
] as const;

type AtlasColorKey = (typeof ATLAS_COLOR_KEYS)[number];
const ATLAS_COLOR_INDEX = new Map<AtlasColorKey, number>(
  ATLAS_COLOR_KEYS.map((key, idx) => [key, idx])
);

const hex = (h: string) =>
  [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => {
  const x = hex(a),
    y = hex(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
};

const fastGauss = (d2: number) =>
  d2 > 8 ? 0 : 1 / (1 + d2 + 0.48 * d2 * d2);

interface P {
  x: number;
  y: number;
}
interface Koi {
  x: number;
  y: number;
  a: number;
  sp: number;
  s: number;
  ph: number;
  tx: number;
  ty: number;
  wanderTimer: number;
  wakeTimer: number;
  seg: P[];
  pat: number[];
  spot: number[];
}
interface Food {
  x: number;
  y: number;
  age: number;
  dead: boolean;
}
interface Ripple {
  x: number;
  y: number;
  t: number;
  life: number;
  speed: number;
  wake?: boolean;
  strong?: boolean;
}
interface StoneWave {
  x: number;
  y: number;
  rx: number;
  ry: number;
  t: number;
  life: number;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}
interface StoneBox {
  x: number;
  y: number;
  rx: number;
  ry: number;
  shoreRx: number;
  shoreRy: number;
}
interface StoneLantern {
  id: string;
  nx: number;
  yPx?: number;
  ny?: number;
  lit: boolean;
}

export default function KoiPondCanvas({ theme }: { theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = useRef(theme === "dark" ? 0 : 1);
  target.current = theme === "dark" ? 0 : 1;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d", { alpha: false })!;

    const glowCanvas = document.createElement("canvas");
    const glowCtx = glowCanvas.getContext("2d")!;
    const bloomScale = 0.14;

    // Offscreen low-res pond backdrop cache (eliminates per-frame full-screen gradients)
    const backdropCanvas = document.createElement("canvas");
    const backdropCtx = backdropCanvas.getContext("2d", { alpha: false })!;
    let backdropScaleX = 0.25;
    let backdropScaleY = 0.25;
    let lastBackdropMix = -1;
    let lastBackdropW = 0;
    let lastBackdropH = 0;

    // Pre-baked stone lantern aura sprite
    const lanternAuraCanvas = document.createElement("canvas");
    lanternAuraCanvas.width = 140;
    lanternAuraCanvas.height = 140;
    const auraCtx = lanternAuraCanvas.getContext("2d")!;
    const bakedAura = auraCtx.createRadialGradient(70, 70, 2, 70, 70, 68);
    bakedAura.addColorStop(0, "rgba(255, 184, 77, 1)");
    bakedAura.addColorStop(1, "rgba(255, 184, 77, 0)");
    auraCtx.fillStyle = bakedAura;
    auraCtx.fillRect(0, 0, 140, 140);

    const atlasCanvas = document.createElement("canvas");
    const atlasCtx = atlasCanvas.getContext("2d")!;
    let atlasStepW = 10;
    let atlasStepH = 18;
    let lastAtlasMix = -1;

    const fs = 13;
    let cw = 8,
      chh = 15,
      cols = 0,
      rows = 0,
      vw = 0,
      vh = 0,
      renderH = 0;
    let worldHeight = Math.max(
      window.innerHeight,
      document.documentElement.scrollHeight
    );

    let val = new Float32Array(0),
      col = new Uint8Array(0);
    let colSin1 = new Float32Array(0),
      colU = new Float32Array(0),
      colBand = new Float32Array(0),
      colSpA = new Float32Array(0),
      colSpB = new Float32Array(0),
      colPx = new Float32Array(0);

    // Preallocated flat buffers for koi segments, eyes, shadows, and ASCII row strings
    const koiPts = new Float32Array(N * 6);
    const eyeBuf = new Float32Array(128);
    let eyeCount = 0;

    let shCap = 2048;
    let shX = new Float32Array(shCap);
    let shY = new Float32Array(shCap);
    let shR = new Float32Array(shCap);
    let shS = new Float32Array(shCap);
    let shCount = 0;

    let rowCodes0 = new Uint16Array(0);
    let rowCodes1 = new Uint16Array(0);
    let rowCodes2 = new Uint16Array(0);
    let rowShadowCodes = new Uint16Array(0);

    const pushShadowBlob = (x: number, y: number, r: number, s: number) => {
      if (shCount >= shCap) {
        shCap *= 2;
        const nx = new Float32Array(shCap);
        const ny = new Float32Array(shCap);
        const nr = new Float32Array(shCap);
        const ns = new Float32Array(shCap);
        nx.set(shX);
        ny.set(shY);
        nr.set(shR);
        ns.set(shS);
        shX = nx;
        shY = ny;
        shR = nr;
        shS = ns;
      }
      shX[shCount] = x;
      shY[shCount] = y;
      shR[shCount] = r;
      shS[shCount] = s;
      shCount++;
    };

    const mouse = { x: -9999, y: -9999 };
    const prevMouse = { x: -9999, y: -9999 };
    let cursorDragDist = 0;
    let isHolding = false;
    let holdTimer = 0;
    const holdClient = { x: 0, y: 0 };

    const stones: StoneBox[] = [];
    const foods: Food[] = [],
      ripples: Ripple[] = [],
      stoneWaves: StoneWave[] = [],
      sparks: Spark[] = [];
    let tmix = target.current;
    let lastAnchorY = Number.NaN;

    let lastScrollY = window.scrollY;
    let scrollVel = 0;
    let flowPhase = 0;

    const stoneLanterns: StoneLantern[] = [
      { id: "lantern-nw", nx: 0.065, yPx: 305, lit: true },
      { id: "lantern-ne", nx: 0.935, yPx: 270, lit: true },
      { id: "lantern-mid-w", nx: 0.055, ny: 0.48, lit: true },
      { id: "lantern-low-e", nx: 0.945, ny: 0.72, lit: true },
    ];

    const rebuildAtlas = (palette: Record<AtlasColorKey, string>) => {
      atlasStepW = Math.ceil(cw + 2);
      atlasStepH = Math.ceil(chh + 2);
      atlasCanvas.width = ATLAS_CHARS.length * atlasStepW;
      atlasCanvas.height = ATLAS_COLOR_KEYS.length * atlasStepH;
      atlasCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);
      atlasCtx.font = `600 ${fs}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
      atlasCtx.textBaseline = "top";

      ATLAS_COLOR_KEYS.forEach((key, rIdx) => {
        atlasCtx.fillStyle = palette[key];
        ATLAS_CHARS.forEach((ch, cIdx) => {
          atlasCtx.fillText(ch, cIdx * atlasStepW + 1, rIdx * atlasStepH + 1);
        });
      });
    };

    const rebuildBackdrop = (
      mixVal: number,
      moonX: number,
      moonY: number,
      moonVis: number,
      sunX: number,
      sunY: number,
      sunVis: number,
      sEase: number
    ) => {
      const bw = Math.max(16, Math.ceil(vw * 0.25));
      const bh = Math.max(16, Math.min(2048, Math.ceil(worldHeight * 0.25)));
      backdropScaleX = bw / Math.max(1, vw);
      backdropScaleY = bh / Math.max(1, worldHeight);

      if (backdropCanvas.width !== bw || backdropCanvas.height !== bh) {
        backdropCanvas.width = bw;
        backdropCanvas.height = bh;
      }

      const bgTop = mix(PAL.dark.bgTop, PAL.light.bgTop, mixVal);
      const bgMid = mix(PAL.dark.bgMid, PAL.light.bgMid, mixVal);
      const bgBottom = mix(PAL.dark.bgBottom, PAL.light.bgBottom, mixVal);

      backdropCtx.globalAlpha = 1;
      const pondGrad = backdropCtx.createLinearGradient(0, 0, 0, bh);
      pondGrad.addColorStop(0, bgTop);
      pondGrad.addColorStop(0.45, bgMid);
      pondGrad.addColorStop(1, bgBottom);
      backdropCtx.fillStyle = pondGrad;
      backdropCtx.fillRect(0, 0, bw, bh);

      if (moonVis > 0.01) {
        backdropCtx.globalAlpha = moonVis;
        const mx = moonX * backdropScaleX;
        const my = moonY * backdropScaleY;
        const mr = Math.max(bw * 0.85, bh * 0.72);
        const mg = backdropCtx.createRadialGradient(
          mx,
          my,
          0,
          mx,
          my + bh * 0.22,
          mr
        );
        mg.addColorStop(0, "rgba(185, 220, 255, 0.24)");
        mg.addColorStop(0.45, "rgba(84, 134, 194, 0.07)");
        mg.addColorStop(1, "rgba(0, 0, 0, 0)");
        backdropCtx.fillStyle = mg;
        backdropCtx.fillRect(0, 0, bw, bh);
      }

      if (sunVis > 0.01) {
        const dawn = Math.sin(sEase * Math.PI);
        backdropCtx.globalAlpha = sunVis;
        const sx = sunX * backdropScaleX;
        const sy = sunY * backdropScaleY;
        const sr = Math.max(bw * 0.9, bh * 0.75);
        const sg = backdropCtx.createRadialGradient(
          sx,
          sy,
          0,
          sx,
          sy + bh * 0.22,
          sr
        );
        sg.addColorStop(
          0,
          dawn > 0.35
            ? "rgba(255, 232, 175, 0.62)"
            : "rgba(255, 251, 228, 0.56)"
        );
        sg.addColorStop(
          0.45,
          dawn > 0.35
            ? "rgba(255, 215, 150, 0.18)"
            : "rgba(255, 246, 210, 0.14)"
        );
        sg.addColorStop(1, "rgba(255, 255, 255, 0)");
        backdropCtx.fillStyle = sg;
        backdropCtx.fillRect(0, 0, bw, bh);
      }
      backdropCtx.globalAlpha = 1;
    };

    const stampGlyph = (
      targetCtx: CanvasRenderingContext2D,
      ch: string,
      colorKey: AtlasColorKey,
      dx: number,
      dy: number
    ) => {
      const cIdx = ATLAS_CHAR_INDEX.get(ch);
      const rIdx = ATLAS_COLOR_INDEX.get(colorKey);
      if (cIdx === undefined || rIdx === undefined) return;
      targetCtx.drawImage(
        atlasCanvas,
        cIdx * atlasStepW + 1,
        rIdx * atlasStepH + 1,
        cw,
        chh,
        dx,
        dy,
        cw,
        chh
      );
    };

    const stampText = (
      targetCtx: CanvasRenderingContext2D,
      text: string,
      colorKey: AtlasColorKey,
      dx: number,
      dy: number
    ) => {
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch !== " ") {
          stampGlyph(targetCtx, ch, colorKey, dx + i * cw, dy);
        }
      }
    };

    const publishLanternHitboxes = () => {
      if (vw < 640) {
        emitLanternsUpdated([]);
        return;
      }
      const list: LanternInfo[] = stoneLanterns.map((lantern) => {
        const lx = Math.floor((lantern.nx * vw) / cw) * cw - cw * 3;
        const ly =
          lantern.yPx !== undefined
            ? lantern.yPx
            : (lantern.ny ?? 0.5) * worldHeight;
        return {
          id: lantern.id,
          x: lx - 6,
          y: ly - 4,
          width: cw * 7 + 12,
          height: chh * 6 + 8,
          lit: lantern.lit,
        };
      });
      emitLanternsUpdated(list);
    };

    const resize = () => {
      // Cap DPR at 1.5 for background ASCII canvas to save 44% fill-rate on 2x displays
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      vw = window.innerWidth;
      vh = window.innerHeight;
      renderH = vh + OVERSCAN * 2;

      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(renderH * dpr);
      canvas.style.width = `${vw}px`;
      canvas.style.height = `${renderH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `600 ${fs}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
      ctx.textBaseline = "top";

      glowCanvas.width = Math.max(1, Math.ceil(vw * bloomScale));
      glowCanvas.height = Math.max(1, Math.ceil(renderH * bloomScale));
      glowCtx.setTransform(bloomScale, 0, 0, bloomScale, 0, 0);
      glowCtx.font = `700 ${fs}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
      glowCtx.textBaseline = "top";

      cw = ctx.measureText("M").width || 8;
      chh = Math.round(fs * 1.15);
      cols = Math.ceil(vw / cw);
      rows = Math.ceil(renderH / chh) + 1;

      val = new Float32Array(cols * rows);
      col = new Uint8Array(cols * rows);
      colSin1 = new Float32Array(cols);
      colU = new Float32Array(cols);
      colBand = new Float32Array(cols);
      colSpA = new Float32Array(cols);
      colSpB = new Float32Array(cols);
      colPx = new Float32Array(cols);

      rowCodes0 = new Uint16Array(cols);
      rowCodes1 = new Uint16Array(cols);
      rowCodes2 = new Uint16Array(cols);
      rowShadowCodes = new Uint16Array(cols);

      for (let x = 0; x < cols; x++) {
        colPx[x] = (x + 0.5) * cw;
      }
      lastAtlasMix = -1;
      lastBackdropMix = -1;
      lastAnchorY = Number.NaN;
    };
    resize();

    const syncWorld = () => {
      worldHeight = Math.max(
        window.innerHeight,
        document.documentElement.scrollHeight
      );
      stones.length = 0;

      document
        .querySelectorAll<HTMLElement>("[data-stepping-stone]")
        .forEach((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          stones.push({
            x: rect.left + window.scrollX + rect.width / 2,
            y: rect.top + window.scrollY + rect.height / 2,
            rx: rect.width / 2 + 28,
            ry: rect.height / 2 + 22,
            shoreRx: Math.max(4, rect.width * 0.5 - 12),
            shoreRy: Math.max(4, rect.height * 0.5 - 11),
          });
        });

      publishLanternHitboxes();
    };
    syncWorld();
    document.fonts?.ready.then(() => {
      resize();
      syncWorld();
    });

    let syncRaf = 0;
    const scheduleSyncWorld = () => {
      if (syncRaf) return;
      syncRaf = requestAnimationFrame(() => {
        syncRaf = 0;
        syncWorld();
      });
    };

    const worldObserver = new ResizeObserver(scheduleSyncWorld);
    worldObserver.observe(document.documentElement);

    const onResize = () => {
      resize();
      syncWorld();
    };

    const pickTarget = (k: Koi) => {
      const pad = 130;
      const litLanterns = stoneLanterns.filter((l) => l.lit);
      if (litLanterns.length > 0 && Math.random() < 0.35) {
        const chosen =
          litLanterns[Math.floor(Math.random() * litLanterns.length)];
        const lx = chosen.nx * vw + (chosen.nx < 0.5 ? 95 : -95);
        const ly =
          chosen.yPx !== undefined
            ? chosen.yPx + 45
            : (chosen.ny ?? 0.5) * worldHeight + 45;
        k.tx = Math.max(pad, Math.min(vw - pad, lx + (Math.random() - 0.5) * 90));
        k.ty = Math.max(
          pad,
          Math.min(worldHeight - pad, ly + (Math.random() - 0.5) * 110)
        );
        k.wanderTimer = 5.5;
        return;
      }

      for (let n = 0; n < 8; n++) {
        const an = k.a + (Math.random() - 0.5) * 1.6,
          d = 280 + Math.random() * 340;
        const x = k.x + Math.cos(an) * d,
          y = k.y + Math.sin(an) * d;
        if (x > pad && x < vw - pad && y > pad && y < worldHeight - pad) {
          k.tx = x;
          k.ty = y;
          k.wanderTimer = 6;
          return;
        }
      }
      k.tx = vw / 2 + (Math.random() - 0.5) * vw * 0.45;
      k.ty = Math.max(
        pad,
        Math.min(worldHeight - pad, k.y + (Math.random() - 0.5) * 520)
      );
      k.wanderTimer = 6;
    };

    const count = 20;
    const kois: Koi[] = Array.from({ length: count }, (_, n) => {
      const s = 1.6 + (n / Math.max(1, count - 1)) * 0.65 + Math.random() * 0.1;
      const x = Math.random() * vw;
      const y = ((n + Math.random()) / count) * worldHeight;
      const a = Math.random() * TWO_PI;
      const base = n % 3;
      const pat: number[] = [];
      let cur = base;
      for (let i = 0; i < N; i++) {
        if (Math.random() < 0.28) cur = Math.floor(Math.random() * 3);
        pat.push(i === 0 ? base : cur);
      }
      const spot = pat.map((c, i) =>
        i > 0 && i < N - 2 && Math.random() < 0.35
          ? (c + 1 + Math.floor(Math.random() * 2)) % 3
          : -1
      );
      const koi: Koi = {
        x,
        y,
        a,
        sp: 32,
        s,
        ph: Math.random() * 6,
        tx: x,
        ty: y,
        wanderTimer: 0,
        wakeTimer: Math.random() * 0.6,
        pat,
        spot,
        seg: Array.from({ length: N }, (_, i) => ({
          x: x - Math.cos(a) * i * 6.8 * s,
          y: y - Math.sin(a) * i * 6.8 * s,
        })),
      };
      pickTarget(koi);
      return koi;
    });

    const addRipple = (
      x: number,
      y: number,
      life = 2.6,
      speed = 75,
      wake = false,
      strong = false
    ) => {
      if (ripples.length > 64) ripples.shift();
      ripples.push({ x, y, t: 0, life, speed, wake, strong });
    };

    const splash = (x: number, y: number, dropletCount = 16) => {
      for (let i = 0; i < dropletCount; i++) {
        const an = Math.random() * TWO_PI,
          v = 30 + Math.random() * 75;
        if (sparks.length > 96) sparks.shift();
        sparks.push({
          x,
          y,
          vx: Math.cos(an) * v,
          vy: Math.sin(an) * v,
          life: 0.5 + Math.random() * 0.4,
        });
      }
      addRipple(x, y, 1.8, 60);
    };

    const dropPellet = (x: number, y: number, withRipple = true) => {
      if (foods.length > 48) foods.shift();
      foods.push({ x, y, age: 0, dead: false });
      if (withRipple) addRipple(x, y, 2.2, 68);
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest(
          "a, button, input, textarea, select, [data-stepping-stone], [data-wooden-deck]"
        )
      ) {
        return;
      }
      isHolding = true;
      holdTimer = 0;
      holdClient.x = e.clientX;
      holdClient.y = e.clientY;
      dropPellet(e.clientX, e.clientY + window.scrollY, true);
    };

    const onUp = () => {
      isHolding = false;
    };

    const onMove = (e: PointerEvent) => {
      const worldX = e.clientX;
      const worldY = e.clientY + window.scrollY;
      mouse.x = worldX;
      mouse.y = worldY;
      holdClient.x = e.clientX;
      holdClient.y = e.clientY;

      if (prevMouse.x > -9000) {
        const dist = Math.hypot(worldX - prevMouse.x, worldY - prevMouse.y);
        const targetEl = e.target as HTMLElement | null;
        const overUI = Boolean(
          targetEl?.closest(
            "[data-stepping-stone], [data-wooden-deck], button, a"
          )
        );
        if (!overUI) {
          cursorDragDist += dist;
          if (cursorDragDist > 48) {
            cursorDragDist = 0;
            addRipple(worldX, worldY, 1.35, 34, true);
          }
        } else {
          cursorDragDist = 0;
        }
      }
      prevMouse.x = worldX;
      prevMouse.y = worldY;
    };

    const onStoneSurface = (e: Event) => {
      const detail = (e as CustomEvent<StoneSurfaceDetail>).detail;
      if (!detail) return;
      stoneWaves.push({
        x: detail.x,
        y: detail.y,
        rx: detail.rx,
        ry: detail.ry,
        t: 0,
        life: 1.45,
      });
    };

    const onShockwave = (e: Event) => {
      const detail = (e as CustomEvent<ShockwaveDetail>).detail;
      if (!detail) return;
      addRipple(detail.x, detail.y, 2.5, 135, false, true);
      addRipple(detail.x, detail.y, 2.0, 92, false, true);
      splash(detail.x, detail.y, 22);

      for (const k of kois) {
        const dx = k.x - detail.x;
        const dy = k.y - detail.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 300 && dist > 1) {
          k.a = Math.atan2(dy, dx);
          k.sp = Math.max(k.sp, k.s * 125 * (1 - dist / 340));
          k.wanderTimer = 1.4;
        }
      }
    };

    const onToggleLantern = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (!id) return;
      const lantern = stoneLanterns.find((l) => l.id === id);
      if (!lantern) return;
      lantern.lit = !lantern.lit;

      const lx = Math.floor((lantern.nx * vw) / cw) * cw + cw * 0.5;
      const ly =
        (lantern.yPx !== undefined
          ? lantern.yPx
          : (lantern.ny ?? 0.5) * worldHeight) +
        chh * 2.5;
      splash(lx, ly, lantern.lit ? 14 : 8);
      publishLanternHitboxes();
    };

    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    window.addEventListener("blur", onUp);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("resize", onResize);
    window.addEventListener(POND_EVENTS.STONE_SURFACE, onStoneSurface);
    window.addEventListener(POND_EVENTS.SHOCKWAVE, onShockwave);
    window.addEventListener(POND_EVENTS.TOGGLE_LANTERN, onToggleLantern);

    let anchorY = Math.round(window.scrollY - OVERSCAN);

    const splat = (
      px: number,
      py: number,
      r: number,
      c: number,
      amp = 1,
      over = false
    ) => {
      const localY = py - anchorY;
      const x0 = Math.max(0, Math.floor((px - r) / cw)),
        x1 = Math.min(cols - 1, Math.floor((px + r) / cw));
      const y0 = Math.max(0, Math.floor((localY - r) / chh)),
        y1 = Math.min(rows - 1, Math.floor((localY + r) / chh));
      const r2 = r * r;
      const invR2 = 0.65 / Math.max(1e-4, r2);
      for (let cy = y0; cy <= y1; cy++) {
        const dy = (cy + 0.5) * chh - localY;
        const dy2 = dy * dy;
        const base = cy * cols;
        for (let cx = x0; cx <= x1; cx++) {
          const dx = (cx + 0.5) * cw - px;
          const d2 = dx * dx + dy2;
          if (d2 >= r2) continue;
          const v = (1 - d2 * invR2) * amp;
          const i = base + cx;
          if (v > val[i] || (over && v > 0.42)) {
            val[i] = v;
            col[i] = c;
          }
        }
      }
    };

    const step = (k: Koi, dt: number, currentBiasY: number) => {
      let best: Food | null = null,
        bd2 = 650 * 650;
      for (let i = 0; i < foods.length; i++) {
        const f = foods[i];
        if (!f.dead) {
          const dx = f.x - k.x;
          const dy = f.y - k.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bd2) {
            bd2 = d2;
            best = f;
          }
        }
      }

      let ta: number,
        want = k.s * 34;

      if (best) {
        const bd = Math.sqrt(bd2);
        ta = Math.atan2(best.y - k.y, best.x - k.x);
        want = bd < 140 ? Math.max(12, k.s * 95 * (bd / 140)) : k.s * 95;
        if (bd < 14 + 8 * k.s) {
          best.dead = true;
          splash(best.x, best.y);
        }
      } else {
        k.wanderTimer -= dt;
        const dx = k.tx - k.x;
        const dy = k.ty - k.y;
        if (k.wanderTimer <= 0 || dx * dx + dy * dy < 19600) {
          pickTarget(k);
        }
        const baseAngle = Math.atan2(k.ty - k.y, k.tx - k.x);
        ta = baseAngle + fastSin(k.ph * 0.25) * 0.14;
      }

      const m = 110;
      let pushX = 0,
        pushY = currentBiasY,
        avoidX = 0,
        avoidY = 0;
      if (k.x < m) pushX += (m - k.x) / m;
      if (k.x > vw - m) pushX -= (k.x - (vw - m)) / m;
      if (k.y < m) pushY += (m - k.y) / m;
      if (k.y > worldHeight - m) pushY -= (k.y - (worldHeight - m)) / m;

      for (let i = 0; i < stones.length; i++) {
        const stone = stones[i];
        const nx = (k.x - stone.x) / stone.rx;
        if (nx > 1.24 || nx < -1.24) continue;
        const ny = (k.y - stone.y) / stone.ry;
        if (ny > 1.24 || ny < -1.24) continue;
        const dist2 = nx * nx + ny * ny;
        if (dist2 > 1.5376) continue;
        const distance = Math.sqrt(dist2);
        const t = (1.24 - distance) / 0.24;
        const force = t * t;
        const direction = distance < 0.001 ? k.ph : Math.atan2(ny, nx);
        avoidX += Math.cos(direction) * force;
        avoidY += Math.sin(direction) * force;
      }

      if (pushX !== 0 || pushY !== 0 || avoidX !== 0 || avoidY !== 0) {
        ta = Math.atan2(
          Math.sin(ta) + pushY * 1.5 + avoidY * 2.5,
          Math.cos(ta) + pushX * 1.5 + avoidX * 2.5
        );
      }

      const mdx = mouse.x - k.x;
      const mdy = mouse.y - k.y;
      if (mdx * mdx + mdy * mdy < 11025) {
        ta = Math.atan2(-mdy, -mdx);
        want = k.s * 85;
      }

      const diff =
        (((ta - k.a + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI - Math.PI;
      const mt = (best ? 2.2 : 1.1) * dt;
      k.a += Math.max(-mt, Math.min(mt, diff));

      k.sp += (want - k.sp) * Math.min(1, dt * 2.5);
      k.x += Math.cos(k.a) * k.sp * dt;
      k.y += Math.sin(k.a) * k.sp * dt;
      k.ph += dt * (3 + k.sp * 0.06);

      k.wakeTimer -= dt * (k.sp / 45);
      if (k.wakeTimer <= 0) {
        k.wakeTimer = 0.65;
        if (
          k.seg[3].y >= anchorY - 40 &&
          k.seg[3].y <= anchorY + renderH + 40
        ) {
          addRipple(k.seg[3].x, k.seg[3].y, 1.5, 26, true);
        }
      }

      k.seg[0].x = k.x;
      k.seg[0].y = k.y;
      const sd = 6.8 * k.s;
      for (let i = 1; i < N; i++) {
        const p = k.seg[i - 1],
          q = k.seg[i];
        const dx = q.x - p.x,
          dy = q.y - p.y,
          l = Math.hypot(dx, dy) || 1;
        q.x = p.x + (dx / l) * sd;
        q.y = p.y + (dy / l) * sd;
      }
    };

    const drawKoi = (k: Koi) => {
      // Frustum-cull offscreen koi before splatting or building shadow blobs
      const maxReach = 96 * k.s;
      if (
        k.y + maxReach < anchorY - 40 ||
        k.y - maxReach > anchorY + renderH + 40
      ) {
        return;
      }

      const u = k.s * 2.2;
      for (let i = 0; i < N; i++) {
        const a = k.seg[Math.max(0, i - 1)],
          b = k.seg[Math.min(N - 1, i + 1)];
        const l = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const tx = (a.x - b.x) / l,
          ty = (a.y - b.y) / l,
          nx = -ty,
          ny = tx;
        const off =
          fastSin(k.ph - i * 0.65) *
          u *
          (0.1 + i * 0.16) *
          (i === 0 ? 0.25 : 1);
        const base = i * 6;
        koiPts[base] = k.seg[i].x + nx * off;
        koiPts[base + 1] = k.seg[i].y + ny * off;
        koiPts[base + 2] = tx;
        koiPts[base + 3] = ty;
        koiPts[base + 4] = nx;
        koiPts[base + 5] = ny;
      }

      for (let i = 0; i < N; i++) {
        const b0 = i * 6;
        const j = Math.min(N - 1, i + 1);
        const b1 = j * 6;
        const px0 = koiPts[b0],
          py0 = koiPts[b0 + 1];
        const dx = koiPts[b1] - px0,
          dy = koiPts[b1 + 1] - py0;
        const w0 = W[i],
          dw = W[j] - w0;

        for (let h = 0; h < 3; h++) {
          const f = h / 3;
          const sx = px0 + dx * f;
          const sy = py0 + dy * f;
          const sr = (w0 + dw * f) * u;
          splat(sx, sy, sr, k.pat[i]);
          pushShadowBlob(sx, sy, sr, k.s);
        }

        if (k.spot[i] >= 0) {
          const sg = i % 2 ? 1 : -1;
          splat(
            px0 + koiPts[b0 + 4] * w0 * u * 0.3 * sg,
            py0 + koiPts[b0 + 5] * w0 * u * 0.3 * sg,
            w0 * u * 0.55,
            k.spot[i],
            1,
            true
          );
        }
      }

      for (const si of [2, 6]) {
        const b0 = si * 6;
        const px = koiPts[b0],
          py = koiPts[b0 + 1],
          tx = koiPts[b0 + 2],
          ty = koiPts[b0 + 3],
          nx = koiPts[b0 + 4],
          ny = koiPts[b0 + 5];
        const big = si === 2 ? 1 : 0.6;
        for (const side of [-1, 1]) {
          const finFlutter = fastSin(k.ph * 0.7 + side) * 0.22 * u;
          for (let j = 1; j <= 4; j++) {
            const d = W[si] * u + j * 0.85 * u * big + finFlutter * j;
            const back = j * 1.1 * u * big;
            splat(
              px + nx * side * d - tx * back,
              py + ny * side * d - ty * back,
              u * (1.0 - j * 0.15) * big,
              1,
              0.72
            );
          }
        }
      }

      const bTail = (N - 1) * 6;
      const tailX = koiPts[bTail],
        tailY = koiPts[bTail + 1],
        tailTx = koiPts[bTail + 2],
        tailTy = koiPts[bTail + 3],
        tailNx = koiPts[bTail + 4],
        tailNy = koiPts[bTail + 5];
      const tl = 2.9 * u;
      const baseWave = fastSin(k.ph - (N - 1) * 0.65) * u * (0.1 + (N - 1) * 0.16);

      for (let f = -2; f <= 2; f++) {
        const len = tl * (0.55 + 0.45 * (Math.abs(f) / 2));
        for (let j = 1; j <= 5; j++) {
          const d = (j / 5) * len;
          const sway =
            fastSin(k.ph - (N - 1 + j * 0.6) * 0.65) *
              u *
              (0.1 + (N - 1) * 0.16 + j * 0.2) -
            baseWave;
          const lat = f * (j / 5) * 1.5 * u + sway;
          const sx = tailX - tailTx * d + tailNx * lat;
          const sy = tailY - tailTy * d + tailNy * lat;
          pushShadowBlob(sx, sy, 0.75 * u * (1 - j * 0.08), k.s);
          splat(sx, sy, 0.9 * u * (1 - j * 0.08), k.pat[N - 2], 0.7);
        }
      }

      const hx = koiPts[0],
        hy = koiPts[1],
        htx = koiPts[2],
        hty = koiPts[3],
        hnx = koiPts[4],
        hny = koiPts[5];
      for (const sd of [-1, 1]) {
        if (eyeCount + 2 <= eyeBuf.length) {
          eyeBuf[eyeCount++] = hx + htx * 0.5 * u + hnx * sd * 2.3 * u;
          eyeBuf[eyeCount++] = hy + hty * 0.5 * u + hny * sd * 2.3 * u;
        }
      }
    };

    const rocks = Array.from({ length: 14 }, (_, i) => ({
      nx: 0.12 + ((i * 0.37) % 0.78),
      ny: (i + 0.35) / 14,
      rx: 42 + (i % 4) * 9,
      ry: 22 + (i % 3) * 6,
      ph: i * 1.15,
    }));

    const weeds = Array.from({ length: 12 }, (_, i) => ({
      nx: i % 2 === 0 ? 0.06 + (i % 3) * 0.04 : 0.88 + (i % 3) * 0.03,
      ny: (i + 0.5) / 12,
      ph: i * 1.7,
    }));

    const bankStones = Array.from({ length: 18 }, (_, i) => {
      const leftSide = i % 2 === 0;
      return {
        nx: leftSide ? 0.015 + (i % 3) * 0.025 : 0.985 - (i % 3) * 0.025,
        ny: (i + 0.4) / 18,
        rx: 68 + (i % 3) * 14,
        ry: 38 + (i % 3) * 8,
        ph: i * 0.85,
      };
    });

    const grassTufts = Array.from({ length: 16 }, (_, i) => {
      const leftSide = i % 2 === 0;
      return {
        nx: leftSide ? 0.02 + (i % 3) * 0.03 : 0.98 - (i % 3) * 0.03,
        ny: (i + 0.55) / 16,
        blades: 7 + (i % 4),
        h: 6 + (i % 3),
        ph: i * 0.7,
      };
    });

    const lilyPads = Array.from({ length: 14 }, (_, index) => ({
      nx:
        index % 2 === 0
          ? 0.08 + Math.random() * 0.14
          : 0.78 + Math.random() * 0.14,
      ny: (index + 0.45) / 14,
      r: 20 + Math.random() * 12,
      notch: Math.random() * TWO_PI,
      flower: index % 2 === 0,
    }));

    const bambooClusters = [
      { nx: 0.024, stalks: 4, topY: 16, lenRows: 22, ph: 0.4 },
      { nx: 0.976, stalks: 4, topY: 16, lenRows: 20, ph: 1.9 },
    ];

    let sh = new Float32Array(0);
    let last = performance.now(),
      time = 0,
      raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) {
        last = now;
        return;
      }

      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      tmix += (target.current - tmix) * Math.min(1, dt * 1.9);

      const currScrollY = window.scrollY;
      const rawScrollVel = (currScrollY - lastScrollY) / Math.max(0.008, dt);
      lastScrollY = currScrollY;
      const clampedVel = Math.max(-2400, Math.min(2400, rawScrollVel));
      scrollVel += (clampedVel - scrollVel) * Math.min(1, dt * 8);
      const currentY = scrollVel / 950;
      flowPhase += currentY * dt * 2.1;

      if (isHolding) {
        holdTimer += dt;
        if (holdTimer >= 0.18) {
          holdTimer = 0;
          const ang = Math.random() * TWO_PI;
          const rad = 10 + Math.random() * 26;
          dropPellet(
            holdClient.x + Math.cos(ang) * rad,
            holdClient.y + currScrollY + Math.sin(ang) * rad,
            false
          );
        }
      }

      anchorY = Math.round(currScrollY - OVERSCAN);
      if (anchorY !== lastAnchorY) {
        lastAnchorY = anchorY;
        canvas.style.transform = `translate3d(0, ${anchorY}px, 0)`;
      }

      const bgTop = mix(PAL.dark.bgTop, PAL.light.bgTop, tmix);
      const kc = [0, 1, 2].map((i) =>
        mix(PAL.dark.koi[i], PAL.light.koi[i], tmix)
      );
      const shadowColor = mix(PAL.dark.shadow, PAL.light.shadow, tmix);
      const glintBright = mix(PAL.dark.glintBright, PAL.light.glintBright, tmix);
      const glintSoft = mix(PAL.dark.glintSoft, PAL.light.glintSoft, tmix);
      const lanternGlowColor = mix(
        PAL.dark.lanternGlow,
        PAL.light.lanternGlow,
        tmix
      );

      if (Math.abs(tmix - lastAtlasMix) > 0.025 || lastAtlasMix < 0) {
        lastAtlasMix = tmix;
        rebuildAtlas({
          rock: mix(PAL.dark.rock, PAL.light.rock, tmix),
          weed: mix(PAL.dark.weed, PAL.light.weed, tmix),
          moss: mix(PAL.dark.moss, PAL.light.moss, tmix),
          grass: mix(PAL.dark.grass, PAL.light.grass, tmix),
          grassTip: mix(PAL.dark.grassTip, PAL.light.grassTip, tmix),
          pad: mix(PAL.dark.pad, PAL.light.pad, tmix),
          padRim: mix(PAL.dark.padRim, PAL.light.padRim, tmix),
          lotus: mix(PAL.dark.lotus, PAL.light.lotus, tmix),
          bamboo: mix(PAL.dark.bamboo, PAL.light.bamboo, tmix),
          bambooNode: mix(PAL.dark.bambooNode, PAL.light.bambooNode, tmix),
          lanternStone: mix(
            PAL.dark.lanternStone,
            PAL.light.lanternStone,
            tmix
          ),
          lanternGlow: lanternGlowColor,
          food: mix(PAL.dark.food, PAL.light.food, tmix),
          waterMid: mix(PAL.dark.waterMid, PAL.light.waterMid, tmix),
          glintSoft,
          glintBright,
          eye: mix(PAL.dark.eye, PAL.light.eye, tmix),
        });
      }

      glowCtx.setTransform(
        bloomScale,
        0,
        0,
        bloomScale,
        0,
        -anchorY * bloomScale
      );
      glowCtx.clearRect(0, anchorY, vw, renderH);

      const mProg = Math.min(1, tmix / 0.65);
      const mEase = mProg * mProg * (3 - 2 * mProg);
      const moonX = vw * (0.28 - 0.22 * mEase);
      const moonY = vh * (0.1 + 0.36 * mEase);
      const moonVis = Math.max(0, 1 - Math.pow(tmix / 0.62, 1.8));

      const sRaw = Math.max(0, (tmix - 0.2) / 0.8);
      const sEase = 1 - Math.pow(1 - sRaw, 3);
      const sunX = vw * (0.86 - 0.16 * sEase);
      const sunY = vh * (0.46 - 0.35 * sEase);
      const sunVis = Math.min(1, sRaw * 1.35);

      if (
        Math.abs(tmix - lastBackdropMix) > 0.008 ||
        lastBackdropW !== vw ||
        lastBackdropH !== worldHeight
      ) {
        lastBackdropMix = tmix;
        lastBackdropW = vw;
        lastBackdropH = worldHeight;
        rebuildBackdrop(
          tmix,
          moonX,
          moonY,
          moonVis,
          sunX,
          sunY,
          sunVis,
          sEase
        );
      }

      ctx.save();
      ctx.translate(0, -anchorY);
      ctx.globalAlpha = 1;

      /* Single Cached Pond Depth + Atmospheric Glow Draw */
      const srcY = Math.max(0, anchorY * backdropScaleY);
      const srcEndY = Math.min(
        backdropCanvas.height,
        (anchorY + renderH) * backdropScaleY
      );
      const srcH = Math.max(1, srcEndY - srcY);
      ctx.drawImage(
        backdropCanvas,
        0,
        srcY,
        backdropCanvas.width,
        srcH,
        0,
        anchorY,
        vw,
        renderH
      );

      /* Submerged Pond Bed Rocks */
      for (const r of rocks) {
        const bx = r.nx * vw,
          by = r.ny * worldHeight;
        if (by + r.ry * 1.3 < anchorY || by - r.ry * 1.3 > anchorY + renderH)
          continue;
        const cx0 = Math.max(0, Math.floor((bx - r.rx * 1.2) / cw)),
          cx1 = Math.min(cols - 1, Math.floor((bx + r.rx * 1.2) / cw));
        const cy0 = Math.max(0, Math.floor((by - anchorY - r.ry * 1.2) / chh)),
          cy1 = Math.min(
            rows - 1,
            Math.floor((by - anchorY + r.ry * 1.2) / chh)
          );
        for (let cy = cy0; cy <= cy1; cy++) {
          let rowStr = "",
            has = false;
          for (let cx = cx0; cx <= cx1; cx++) {
            const dx = ((cx + 0.5) * cw - bx) / r.rx,
              dy = (anchorY + (cy + 0.5) * chh - by) / r.ry;
            const d = Math.hypot(dx, dy),
              an = Math.atan2(dy, dx);
            const edge =
              1 +
              0.14 * fastSin(3 * an + r.ph) +
              0.09 * fastSin(5 * an + r.ph * 2);
            if (d < edge) {
              const lit =
                0.5 +
                0.5 *
                  ((dx * 0.45 + dy * 0.75) / Math.max(d, 0.3)) *
                  Math.min(1, d * 1.4) +
                (d / edge) * 0.25;
              rowStr +=
                lit > 0.85 ? "#" : lit > 0.65 ? "=" : lit > 0.45 ? ":" : ".";
              has = true;
            } else rowStr += " ";
          }
          if (has) {
            const wob = fastSin(time * 1.3 + cy * 0.8 + r.ph) * 2.2;
            ctx.globalAlpha = 0.16;
            stampText(
              ctx,
              rowStr,
              "rock",
              cx0 * cw + wob + 2,
              anchorY + cy * chh + 1
            );
            ctx.globalAlpha = 0.42;
            stampText(ctx, rowStr, "rock", cx0 * cw + wob, anchorY + cy * chh);
          }
        }
      }

      /* Submerged Pond Weeds */
      ctx.globalAlpha = 0.45;
      for (const w of weeds) {
        const bx = w.nx * vw,
          by = w.ny * worldHeight;
        if (by < anchorY - 120 || by > anchorY + renderH + 120) continue;
        for (let b = 0; b < 5; b++) {
          const len = 6 + (b % 3) * 2;
          for (let k = 0; k < len; k++) {
            const sway =
              fastSin(time * 0.9 + w.ph + b * 0.6 + k * 0.4) * (2 + k * 1.6) +
              currentY * k * 1.8;
            stampGlyph(
              ctx,
              k === len - 1 ? "^" : k % 2 ? "(" : ")",
              "weed",
              Math.floor((bx + (b - 2) * cw * 1.3 + sway) / cw) * cw,
              Math.floor((by - k * chh) / chh) * chh
            );
          }
        }
      }

      /* Crescent Moon Reflection */
      if (moonVis > 0.03 && moonY - 40 < anchorY + renderH) {
        const mr = 34;
        const x0 = Math.max(0, Math.floor((moonX - mr) / cw)),
          x1 = Math.min(cols - 1, Math.floor((moonX + mr) / cw));
        const y0 = Math.max(0, Math.floor((moonY - anchorY - mr) / chh)),
          y1 = Math.min(rows - 1, Math.floor((moonY - anchorY + mr) / chh));
        ctx.globalAlpha = moonVis * 0.72;
        glowCtx.globalAlpha = moonVis * 0.9;
        for (let cy = y0; cy <= y1; cy++) {
          const wob = fastSin(time * 2.2 + cy * 0.9) * 3.5;
          for (let cx = x0; cx <= x1; cx++) {
            const dx = ((cx + 0.5) * cw - (moonX + wob)) / mr;
            const dy = (anchorY + (cy + 0.5) * chh - moonY) / (mr * 0.88);
            const d = Math.hypot(dx, dy);
            const cut = Math.hypot(dx - 0.36, dy + 0.14);
            if (d < 1 && cut > 0.78) {
              const ch =
                d > 0.84 ? (dx < 0 ? "(" : ")") : cut < 0.9 ? ":" : "o";
              stampGlyph(ctx, ch, "glintBright", cx * cw, anchorY + cy * chh);
              stampGlyph(
                glowCtx,
                ch,
                "glintBright",
                cx * cw,
                anchorY + cy * chh
              );
            }
          }
        }
      }

      /* Sun Reflection */
      if (sunVis > 0.03 && sunY - 60 < anchorY + renderH) {
        const sr = 42;
        const x0 = Math.max(0, Math.floor((sunX - sr * 1.4) / cw)),
          x1 = Math.min(cols - 1, Math.floor((sunX + sr * 1.4) / cw));
        const y0 = Math.max(0, Math.floor((sunY - anchorY - sr * 1.4) / chh)),
          y1 = Math.min(
            rows - 1,
            Math.floor((sunY - anchorY + sr * 1.4) / chh)
          );
        ctx.globalAlpha = sunVis * 0.85;
        glowCtx.globalAlpha = sunVis * 0.95;
        for (let cy = y0; cy <= y1; cy++) {
          const wob = fastSin(time * 2.5 + cy * 0.85) * 3.0;
          for (let cx = x0; cx <= x1; cx++) {
            const dx = ((cx + 0.5) * cw - (sunX + wob)) / sr;
            const dy = (anchorY + (cy + 0.5) * chh - sunY) / (sr * 0.86);
            const d = Math.hypot(dx, dy);
            if (d < 0.78) {
              const ch = d < 0.42 ? "@" : d < 0.62 ? "*" : "o";
              stampGlyph(ctx, ch, "glintBright", cx * cw, anchorY + cy * chh);
              stampGlyph(
                glowCtx,
                ch,
                "glintBright",
                cx * cw,
                anchorY + cy * chh
              );
            } else if (d < 1.32) {
              const an = Math.atan2(dy, dx);
              const ray = fastSin(an * 8 + time * 1.5);
              if (ray > 0.65) {
                const ch = d < 1.05 ? "+" : "~";
                stampGlyph(ctx, ch, "glintBright", cx * cw, anchorY + cy * chh);
                stampGlyph(
                  glowCtx,
                  ch,
                  "glintBright",
                  cx * cw,
                  anchorY + cy * chh
                );
              }
            }
          }
        }
      }

      /* Advance Stone Surfacing Waterline Waves */
      for (let i = stoneWaves.length - 1; i >= 0; i--) {
        stoneWaves[i].t += dt;
        if (stoneWaves[i].t >= stoneWaves[i].life) {
          stoneWaves.splice(i, 1);
        }
      }

      /* Precompute Column Lookup Tables Once Per Frame */
      for (let x = 0; x < cols; x++) {
        const px = colPx[x];
        colSin1[x] = fastSin(px * 0.011 - time * 0.3) * 1.1;
        colU[x] = px * 0.016;
        colBand[x] = px * 0.03;
        colSpA[x] = px * 0.9 + time * 3.1;
        colSpB[x] = px * 0.37 - time * 2.3;
      }

      /* Water Ripples + Opaque-Stone Early-Out + Stone Shoreline Meniscus */
      const maxPondDepth = Math.max(worldHeight * 0.92, vh * 2.2);
      const visibleStones = stones.filter(
        (s) =>
          s.y + s.shoreRy * 1.25 >= anchorY &&
          s.y - s.shoreRy * 1.25 <= anchorY + renderH
      );
      const nightBaseScale = 0.24 * (1 - tmix);
      const dayBaseScale = 0.64 * tmix;
      const t045 = time * 0.45;
      const t030 = time * 0.3;
      const t038 = time * 0.38;
      const t027 = time * 0.27;
      const t240 = time * 2.4;

      for (let y = 0; y < rows; y++) {
        const rowY = anchorY + y * chh;
        const py = rowY + 0.5 * chh;
        const swayY = fastSin(py * 0.008 + time * 0.6 - flowPhase * 0.35) * 14;
        const moonColX = moonX + swayY;
        const sunColX = sunX + swayY;

        const moonDepth = Math.max(0, py - moonY) / maxPondDepth;
        const invMoonSpread =
          1 / (vw * (0.16 + Math.pow(moonDepth, 0.72) * 0.58));
        const moonAtten = Math.pow(Math.max(0.05, 1 - moonDepth * 0.84), 1.35);
        const belowMoon =
          py >= moonY - 12 ? 1 : Math.max(0, 1 - (moonY - py) / 40);
        const moonRowGain = moonVis * belowMoon * moonAtten;

        const sunDepth = Math.max(0, py - sunY) / maxPondDepth;
        const invSunSpread =
          1 / (vw * (0.18 + Math.pow(sunDepth, 0.72) * 0.58));
        const sunAtten = Math.pow(Math.max(0.06, 1 - sunDepth * 0.82), 1.3);
        const belowSun =
          py >= sunY - 12 ? 1 : Math.max(0, 1 - (sunY - py) / 40);
        const sunRowGain = sunVis * belowSun * sunAtten;

        const ambientDepthFade = Math.max(
          0.08,
          1 - Math.max(0, py) / maxPondDepth
        );
        const rowAmbient = (nightBaseScale + dayBaseScale) * ambientDepthFade;
        const shoreDepthGain = Math.max(0.45, ambientDepthFade);

        const rowStones = visibleStones.filter(
          (s) => Math.abs(py - s.y) <= s.shoreRy * 1.15
        );
        const rowWaves = stoneWaves.filter(
          (w) => Math.abs(py - w.y) <= w.ry * 1.45
        );

        const sinPyWave =
          fastSin(py * 0.012 + time * 0.35 - flowPhase * 0.4) * 1.1;
        const pyV = py * 0.021 - flowPhase * 0.45;
        const pyBand = py * 0.08 + time * 0.7 - flowPhase * 1.2;
        const sinPyBand = fastSin(py * 0.1 - time * 0.5 + flowPhase * 0.8);
        const pySpA = py * 0.7 - flowPhase * 1.5;
        const pySpB = -py * 1.3 + flowPhase * 1.1;

        for (let x = 0; x < cols; x++) {
          const px = colPx[x];

          // Early-out for cells strictly hidden underneath opaque stepping stones
          let stoneShore = 0;
          let occludedByStone = false;
          for (let si = 0; si < rowStones.length; si++) {
            const st = rowStones[si];
            const nx = Math.abs(px - st.x) / st.shoreRx;
            if (nx > 1.15) continue;
            const ny = Math.abs(py - st.y) / st.shoreRy;
            if (ny > 1.15) continue;
            const nx2 = nx * nx;
            const ny2 = ny * ny;
            const dStone = Math.sqrt(
              nx2 * Math.sqrt(nx2) + ny2 * Math.sqrt(ny2)
            );
            if (dStone < 0.96) {
              occludedByStone = true;
              break;
            }
            if (dStone >= 1.02 && dStone <= 1.14) {
              const lap =
                0.5 + 0.5 * fastSin(t240 - dStone * 34 + px * 0.04);
              const edgeBoost =
                (1 - Math.abs(dStone - 1.07) / 0.07) * (0.38 + 0.34 * lap);
              if (edgeBoost > stoneShore) stoneShore = edgeBoost;
            }
          }
          if (occludedByStone) continue;

          for (let wi = 0; wi < rowWaves.length; wi++) {
            const sw = rowWaves[wi];
            const progress = sw.t / sw.life;
            const targetD = 1.01 + progress * 0.34;
            const nx = Math.abs(px - sw.x) / sw.rx;
            const ny = Math.abs(py - sw.y) / sw.ry;
            const nx2 = nx * nx;
            const ny2 = ny * ny;
            const dStone = Math.sqrt(
              nx2 * Math.sqrt(nx2) + ny2 * Math.sqrt(ny2)
            );
            const bandDist = Math.abs(dStone - targetD);
            if (bandDist < 0.055 && dStone >= 1.0) {
              const waveBoost =
                (1 - bandDist / 0.055) * (1 - progress) * 0.92;
              if (waveBoost > stoneShore) stoneShore = waveBoost;
            }
          }

          const u = colU[x] + sinPyWave;
          const v = pyV + colSin1[x];
          const a = fastSin(u * 2.1 + t045 + fastSin(v * 1.7 - t030) * 1.3);
          const b = fastSin(v * 2.3 - t038 + fastSin(u * 1.4 + t027) * 1.3);
          const x1 = 1 - Math.abs(a + b) * 0.5;
          const x2 = x1 * x1;
          const rd = x2 * x2;
          const band = Math.max(0, fastSin(colBand[x] + pyBand) * sinPyBand);
          const m = Math.max(rd, band * 0.5);

          const dm = (px - moonColX) * invMoonSpread;
          const ds = (px - sunColX) * invSunSpread;
          const gMoon =
            moonRowGain > 0.002 ? fastGauss(dm * dm) * moonRowGain : 0;
          const gSun = sunRowGain > 0.002 ? fastGauss(ds * ds) * sunRowGain : 0;

          const sp = Math.max(
            0,
            fastSin(colSpA[x] + pySpA) * fastSin(colSpB[x] + pySpB)
          );
          const sp3 = sp * sp * sp;

          const I =
            m * (rowAmbient + 0.92 * gMoon + 0.56 * gSun) +
            sp3 * (gMoon * 0.65 + gSun * 0.35) +
            stoneShore * shoreDepthGain;

          if (stoneShore > 0.42) {
            ctx.globalAlpha = 0.88;
            stampGlyph(ctx, "~", "glintBright", x * cw, rowY);
            glowCtx.globalAlpha = 0.55;
            stampGlyph(glowCtx, "~", "glintBright", x * cw, rowY);
          } else if (I > 0.6) {
            ctx.globalAlpha = 0.85;
            stampGlyph(ctx, "+", "glintBright", x * cw, rowY);
          } else if (I > 0.32) {
            ctx.globalAlpha = 0.56;
            stampGlyph(ctx, "-", "glintSoft", x * cw, rowY);
          } else if (I > 0.14) {
            ctx.globalAlpha = 0.42;
            stampGlyph(ctx, ".", "waterMid", x * cw, rowY);
          }
        }
      }

      /* ASCII Lily Pads & Lotus Blossoms */
      for (const pad of lilyPads) {
        const bx = pad.nx * vw,
          by = pad.ny * worldHeight;
        if (by + pad.r * 1.3 < anchorY || by - pad.r * 1.3 > anchorY + renderH)
          continue;
        const bobY = fastSin(time * 1.1 + pad.notch) * 1.5 + currentY * 2.5;
        const x0 = Math.max(0, Math.floor((bx - pad.r * 1.2) / cw)),
          x1 = Math.min(cols - 1, Math.floor((bx + pad.r * 1.2) / cw));
        const y0 = Math.max(0, Math.floor((by - anchorY - pad.r * 1.2) / chh)),
          y1 = Math.min(
            rows - 1,
            Math.floor((by - anchorY + pad.r * 1.2) / chh)
          );
        ctx.globalAlpha = 0.8;
        for (let cy = y0; cy <= y1; cy++) {
          for (let cx = x0; cx <= x1; cx++) {
            const dx = ((cx + 0.5) * cw - bx) / pad.r;
            const dy =
              (anchorY + (cy + 0.5) * chh - (by + bobY)) / (pad.r * 0.76);
            const d = Math.hypot(dx, dy);
            const an = Math.atan2(dy, dx);
            const diff = Math.abs(
              ((an - pad.notch + Math.PI) % TWO_PI) - Math.PI
            );
            if (d < 1 && diff > 0.24) {
              stampGlyph(
                ctx,
                d > 0.84 ? "o" : ".",
                d > 0.82 ? "padRim" : "pad",
                cx * cw,
                anchorY + cy * chh
              );
            }
          }
        }
        if (pad.flower) {
          const fx = Math.floor(bx / cw) * cw;
          const fy = Math.floor((by + bobY) / chh) * chh;
          ctx.globalAlpha = 0.92;
          stampText(ctx, "{*}", "lotus", fx - cw, fy);
        }
      }

      /* Surface Ripples & Skipping-Stone Shockwaves */
      ctx.strokeStyle = glintSoft;
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i];
        r.t += dt;
        if (r.t > r.life) {
          ripples.splice(i, 1);
          continue;
        }
        const fade = 1 - r.t / r.life,
          rad = r.t * r.speed;
        if (r.y + rad < anchorY || r.y - rad > anchorY + renderH) continue;
        ctx.lineWidth = r.strong ? 1.8 : r.wake ? 1 : 1.4;
        const rings: [number, number][] = r.strong
          ? [
              [1, 0.86],
              [0.82, 0.65],
              [0.64, 0.45],
              [0.45, 0.28],
            ]
          : r.wake
            ? [
                [1, 0.28],
                [0.6, 0.16],
              ]
            : [
                [1, 0.7],
                [0.7, 0.45],
                [0.42, 0.25],
              ];
        for (const [k, al] of rings) {
          const rr = rad * k;
          if (rr < 2) continue;
          ctx.globalAlpha = fade * al;
          ctx.beginPath();
          ctx.ellipse(r.x, r.y, rr, rr * 0.72, 0, 0, TWO_PI);
          ctx.stroke();
        }
      }

      val.fill(0);
      eyeCount = 0;
      shCount = 0;
      const koiFlowBias = Math.max(-0.65, Math.min(0.65, currentY * 0.45));
      for (let i = 0; i < kois.length; i++) {
        const k = kois[i];
        step(k, dt, koiFlowBias);
        drawKoi(k);
      }

      /* Koi Underwater Shadows (Zero-Allocation Flat Buffers) */
      if (sh.length !== cols * rows) sh = new Float32Array(cols * rows);
      else sh.fill(0);
      const activeLx =
        (moonX * moonVis + sunX * sunVis) / Math.max(0.01, moonVis + sunVis);
      const activeElev = (1 - mEase) * moonVis + sEase * sunVis;
      const lightNormX = (activeLx / Math.max(1, vw) - 0.5) * 2;
      const sox = -lightNormX * 14;
      const soy = 18 - activeElev * 5;

      for (let bi = 0; bi < shCount; bi++) {
        const bs = shS[bi];
        const ox = shX[bi] + sox * bs;
        const oy = shY[bi] + soy * bs;
        const r = shR[bi] * 1.15;
        const r2 = r * r;
        const invR2 = 0.85 / Math.max(1e-4, r2);
        const x0 = Math.max(0, Math.floor((ox - r) / cw)),
          x1 = Math.min(cols - 1, Math.floor((ox + r) / cw));
        const y0 = Math.max(0, Math.floor((oy - anchorY - r) / chh)),
          y1 = Math.min(rows - 1, Math.floor((oy - anchorY + r) / chh));
        for (let cy = y0; cy <= y1; cy++) {
          const dy = anchorY + (cy + 0.5) * chh - oy;
          const dy2 = dy * dy;
          const base = cy * cols;
          for (let cx = x0; cx <= x1; cx++) {
            const dx = (cx + 0.5) * cw - ox;
            const d2 = dx * dx + dy2;
            if (d2 >= r2) continue;
            const v = 0.85 - d2 * invR2;
            const idx = base + cx;
            if (v > sh[idx]) sh[idx] = v;
          }
        }
      }

      ctx.fillStyle = shadowColor;
      ctx.globalAlpha = 0.5 + tmix * 0.15;
      for (let y = 0; y < rows; y++) {
        let has = false;
        const base = y * cols;
        for (let x = 0; x < cols; x++) {
          const v = sh[base + x];
          if (v > 0.05 && val[base + x] <= 0.08) {
            rowShadowCodes[x] = v > 0.55 ? 61 : v > 0.35 ? 45 : v > 0.18 ? 58 : 46;
            has = true;
          } else {
            rowShadowCodes[x] = 32;
          }
        }
        if (has) {
          ctx.fillText(
            String.fromCharCode.apply(
              null,
              rowShadowCodes as unknown as number[]
            ),
            0,
            anchorY + y * chh
          );
        }
      }

      /* ASCII Koi Bodies (Preallocated Char-Code Row Buffers) */
      ctx.globalAlpha = 1;
      glowCtx.globalAlpha = 0.85;
      for (let y = 0; y < rows; y++) {
        let has0 = false,
          has1 = false,
          has2 = false;
        const base = y * cols;
        for (let x = 0; x < cols; x++) {
          const v = val[base + x];
          if (v > 0.08) {
            const boosted = Math.min(1, v + tmix * 0.14);
            const c = col[base + x];
            const code = RAMP.charCodeAt(Math.min(9, 2 + Math.floor(boosted * 8)));
            rowCodes0[x] = c === 0 ? code : 32;
            rowCodes1[x] = c === 1 ? code : 32;
            rowCodes2[x] = c === 2 ? code : 32;
            if (c === 0) has0 = true;
            else if (c === 1) has1 = true;
            else has2 = true;
          } else {
            rowCodes0[x] = 32;
            rowCodes1[x] = 32;
            rowCodes2[x] = 32;
          }
        }
        const drawY = anchorY + y * chh;
        if (has0) {
          const str = String.fromCharCode.apply(
            null,
            rowCodes0 as unknown as number[]
          );
          ctx.fillStyle = kc[0];
          ctx.fillText(str, 0, drawY);
          glowCtx.fillStyle = kc[0];
          glowCtx.fillText(str, 0, drawY);
        }
        if (has1) {
          const str = String.fromCharCode.apply(
            null,
            rowCodes1 as unknown as number[]
          );
          ctx.fillStyle = kc[1];
          ctx.fillText(str, 0, drawY);
          glowCtx.fillStyle = kc[1];
          glowCtx.fillText(str, 0, drawY);
        }
        if (has2) {
          const str = String.fromCharCode.apply(
            null,
            rowCodes2 as unknown as number[]
          );
          ctx.fillStyle = kc[2];
          ctx.fillText(str, 0, drawY);
          glowCtx.fillStyle = kc[2];
          glowCtx.fillText(str, 0, drawY);
        }
      }

      /* Atlas-Stamped Koi Eyes */
      for (let ei = 0; ei < eyeCount; ei += 2) {
        const eyRaw = eyeBuf[ei + 1];
        if (eyRaw < anchorY - 20 || eyRaw > anchorY + renderH + 20) continue;
        const ex = Math.floor(eyeBuf[ei] / cw) * cw;
        const ey = anchorY + Math.floor((eyRaw - anchorY) / chh) * chh;
        ctx.fillStyle = bgTop;
        ctx.fillRect(ex, ey, cw, chh);
        stampGlyph(ctx, "o", "eye", ex, ey);
      }

      /* ASCII Food Pellets & Sparks */
      for (let i = foods.length - 1; i >= 0; i--) {
        const f = foods[i];
        f.age += dt;
        if (f.dead || f.age > 14) {
          foods.splice(i, 1);
          continue;
        }
        const alpha = f.age > 11 ? (14 - f.age) / 3 : 1;
        const ch = Math.floor(f.age * 4) % 2 ? "*" : "@";
        const fx = Math.floor(f.x / cw) * cw,
          fy = Math.floor(f.y / chh) * chh;
        ctx.globalAlpha = alpha;
        stampGlyph(ctx, ch, "food", fx, fy);
        glowCtx.globalAlpha = alpha;
        stampGlyph(glowCtx, ch, "food", fx, fy);
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life -= dt;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.94;
        s.vy *= 0.94;
        const alpha = Math.min(1, s.life * 2.5);
        const ch = s.life > 0.4 ? "*" : s.life > 0.2 ? "o" : ".";
        const sx = Math.floor(s.x / cw) * cw,
          sy = Math.floor(s.y / chh) * chh;
        ctx.globalAlpha = alpha;
        stampGlyph(ctx, ch, "food", sx, sy);
        glowCtx.globalAlpha = alpha;
        stampGlyph(glowCtx, ch, "food", sx, sy);
      }

      /* Mossy Shoreline Stones & Pond-Edge Grass */
      for (const b of bankStones) {
        const bx = b.nx * vw,
          by = b.ny * worldHeight;
        if (by + b.ry * 1.3 < anchorY || by - b.ry * 1.3 > anchorY + renderH)
          continue;
        const cx0 = Math.max(0, Math.floor((bx - b.rx * 1.2) / cw)),
          cx1 = Math.min(cols - 1, Math.floor((bx + b.rx * 1.2) / cw));
        const cy0 = Math.max(0, Math.floor((by - anchorY - b.ry * 1.2) / chh)),
          cy1 = Math.min(
            rows - 1,
            Math.floor((by - anchorY + b.ry * 1.2) / chh)
          );
        ctx.globalAlpha = 0.85;
        for (let cy = cy0; cy <= cy1; cy++) {
          for (let cx = cx0; cx <= cx1; cx++) {
            const dx = ((cx + 0.5) * cw - bx) / b.rx,
              dy = (anchorY + (cy + 0.5) * chh - by) / b.ry;
            const d = Math.hypot(dx, dy),
              an = Math.atan2(dy, dx);
            const edge =
              1 +
              0.14 * fastSin(3 * an + b.ph) +
              0.08 * fastSin(5 * an + b.ph * 1.7);
            if (d < edge) {
              const isMoss = dy < -0.15 + 0.18 * fastSin(cx * 0.7 + b.ph);
              const ch = isMoss
                ? d > 0.75
                  ? "."
                  : "m"
                : d > 0.78
                  ? ":"
                  : "#";
              stampGlyph(
                ctx,
                ch,
                isMoss ? "moss" : "rock",
                cx * cw,
                anchorY + cy * chh
              );
            }
          }
        }
      }

      ctx.globalAlpha = 0.88;
      for (const tuft of grassTufts) {
        const bx = tuft.nx * vw,
          by = tuft.ny * worldHeight;
        if (by + 40 < anchorY || by - tuft.h * chh - 40 > anchorY + renderH)
          continue;
        for (let b = 0; b < tuft.blades; b++) {
          const offset = (b - (tuft.blades - 1) / 2) * cw * 1.25;
          const height =
            tuft.h - (Math.abs(b - Math.floor(tuft.blades / 2)) % 3);
          const lean = (b - (tuft.blades - 1) / 2) * 0.28;
          for (let k = 0; k < height; k++) {
            const progress = k / Math.max(1, height - 1);
            const breeze =
              fastSin(time * 1.35 + tuft.ph + b * 0.45 + k * 0.35) *
                (1.5 + k * 1.8) +
              currentY * k * 1.4;
            const gx =
              Math.floor((bx + offset + lean * k * cw * 0.7 + breeze) / cw) *
              cw;
            const gy = Math.floor((by - k * chh) / chh) * chh;
            if (gx < 0 || gx >= vw || gy < anchorY || gy >= anchorY + renderH)
              continue;
            const ch =
              k === height - 1
                ? "'"
                : breeze + lean * 4 > 1.2
                  ? "/"
                  : breeze + lean * 4 < -1.2
                    ? "\\"
                    : "|";
            stampGlyph(
              ctx,
              ch,
              progress > 0.65 ? "grassTip" : "grass",
              gx,
              gy
            );
          }
        }
      }

      /* ASCII Bamboo Groves */
      if (vw >= 768 && anchorY < 480) {
        for (const grove of bambooClusters) {
          const baseX = grove.nx * vw;
          const isLeft = grove.nx < 0.5;
          for (let s = 0; s < grove.stalks; s++) {
            const sxBase = baseX + (isLeft ? s * cw * 2.1 : -s * cw * 2.1);
            const rowsLen = grove.lenRows - s * 2;
            for (let r = 0; r < rowsLen; r++) {
              const py = grove.topY + r * chh;
              if (py < anchorY || py > anchorY + renderH) continue;
              const sway =
                fastSin(time * 0.85 + grove.ph + s * 0.6 + r * 0.08) *
                  (r * 0.35) +
                currentY * r * 0.45;
              const px = Math.floor((sxBase + sway) / cw) * cw;
              const isNode = r > 0 && r % 5 === 0;
              ctx.globalAlpha = 0.78 - s * 0.1;
              stampText(
                ctx,
                isNode ? "=" : "||",
                isNode ? "bambooNode" : "bamboo",
                px,
                py
              );

              if (isNode && s < 2) {
                const leafDir = isLeft ? 1 : -1;
                stampText(
                  ctx,
                  isLeft ? "~`" : "`~",
                  "grassTip",
                  px + leafDir * cw * 2,
                  py + chh * 0.5
                );
              }
            }
          }
        }
      }

      /* Interactive Stone Tōrō Lanterns (Pre-Baked Aura Sprite) */
      if (vw >= 640) {
        const lanternArt = [
          "  /^\\  ",
          " /===\\ ",
          " [###] ",
          " \\===/ ",
          "  | |  ",
          " [===] ",
        ];
        const flicker =
          0.88 + 0.12 * fastSin(time * 5.2) * fastSin(time * 3.1 + 1.57);

        for (const lantern of stoneLanterns) {
          const lx = Math.floor((lantern.nx * vw) / cw) * cw - cw * 3;
          const ly =
            lantern.yPx !== undefined
              ? lantern.yPx
              : (lantern.ny ?? 0.5) * worldHeight;

          if (ly < anchorY - 120 || ly > anchorY + renderH + 160) continue;

          if (lantern.lit) {
            const fireX = lx + cw * 3.5;
            const fireY = ly + chh * 2.5;
            ctx.globalAlpha = Math.max(0, (0.22 - tmix * 0.12) * flicker);
            ctx.drawImage(lanternAuraCanvas, fireX - 70, fireY - 70);
          }

          for (let lineIdx = 0; lineIdx < lanternArt.length; lineIdx++) {
            const lineY = ly + lineIdx * chh;
            if (lineIdx === 2) {
              ctx.globalAlpha = 0.85;
              stampText(ctx, " [   ] ", "lanternStone", lx, lineY);

              if (lantern.lit) {
                ctx.globalAlpha = (0.95 - tmix * 0.25) * flicker;
                stampText(ctx, "  ###  ", "lanternGlow", lx, lineY);

                glowCtx.globalAlpha = (0.95 - tmix * 0.45) * flicker;
                stampText(glowCtx, "  ###  ", "lanternGlow", lx, lineY);
              } else {
                ctx.globalAlpha = 0.45;
                stampText(ctx, "  ...  ", "lanternStone", lx, lineY);
              }
            } else {
              ctx.globalAlpha = 0.82;
              stampText(ctx, lanternArt[lineIdx], "lanternStone", lx, lineY);
            }
          }

          if (lantern.lit) {
            for (let refRow = 1; refRow <= 6; refRow++) {
              const ry = ly + (lanternArt.length + refRow) * chh;
              if (ry < anchorY || ry > anchorY + renderH) continue;
              const wob = fastSin(time * 2.4 + refRow * 1.1) * 3.5;
              const al = (1 - refRow / 7) * (0.48 - tmix * 0.28) * flicker;
              ctx.globalAlpha = Math.max(0, al);
              stampText(
                ctx,
                refRow % 2 ? "  ~*~  " : "   -   ",
                "lanternGlow",
                lx + wob,
                ry
              );
            }
          }
        }
      }

      /* Single Hardware-Upscaled Phosphor Bloom Pass */
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalCompositeOperation = tmix < 0.5 ? "lighter" : "screen";
      ctx.globalAlpha = 0.72 * (1 - tmix * 0.35);
      ctx.drawImage(glowCanvas, -2, anchorY - 1, vw + 4, renderH + 2);
      ctx.restore();

      ctx.globalAlpha = 1;
      ctx.restore();
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      if (syncRaf) cancelAnimationFrame(syncRaf);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
      window.removeEventListener(POND_EVENTS.STONE_SURFACE, onStoneSurface);
      window.removeEventListener(POND_EVENTS.SHOCKWAVE, onShockwave);
      window.removeEventListener(POND_EVENTS.TOGGLE_LANTERN, onToggleLantern);
      worldObserver.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute top-0 left-0 block will-change-transform"
      aria-label="Interactive ASCII koi garden pond. Click or hold on water to feed koi, sweep cursor to ripple, and click lanterns or skipping pebbles."
    />
  );
}
