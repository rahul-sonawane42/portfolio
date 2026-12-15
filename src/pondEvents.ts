export interface StoneSurfaceDetail {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface ShockwaveDetail {
  x: number;
  y: number;
}

export interface LanternInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  lit: boolean;
}

export const POND_EVENTS = {
  STONE_SURFACE: "pond:stone-surface",
  SHOCKWAVE: "pond:shockwave",
  LANTERNS_UPDATED: "pond:lanterns-updated",
  TOGGLE_LANTERN: "pond:toggle-lantern",
} as const;

export function emitStoneSurface(detail: StoneSurfaceDetail) {
  window.dispatchEvent(
    new CustomEvent<StoneSurfaceDetail>(POND_EVENTS.STONE_SURFACE, { detail })
  );
}

export function emitShockwave(detail: ShockwaveDetail) {
  window.dispatchEvent(
    new CustomEvent<ShockwaveDetail>(POND_EVENTS.SHOCKWAVE, { detail })
  );
}

export function emitLanternsUpdated(lanterns: LanternInfo[]) {
  window.dispatchEvent(
    new CustomEvent<LanternInfo[]>(POND_EVENTS.LANTERNS_UPDATED, {
      detail: lanterns,
    })
  );
}

export function emitToggleLantern(id: string) {
  window.dispatchEvent(
    new CustomEvent<{ id: string }>(POND_EVENTS.TOGGLE_LANTERN, {
      detail: { id },
    })
  );
}
