/**
 * A camera's areas (jarvis-server docs/cc/porch-feed.md assumption 3, internal/modules/cc/porch/
 * areas.go): polygons on the camera's picture in 0..1 coordinates (x right, y down), each with a
 * kind. The limits here mirror the server's ValidateAreas so the app says what's wrong before saving.
 */

export type Point = [number, number];

export interface Area {
  id: string;
  kind: string;
  points: Point[];
}

export const AREA_KINDS = [
  { kind: 'porch', label: 'Porch' },
  { kind: 'path', label: 'Path' },
  { kind: 'driveway', label: 'Driveway' },
  { kind: 'curb', label: 'Curb' },
  { kind: 'street', label: 'Street' },
  { kind: 'bin', label: 'Bin' },
] as const;

export const MAX_AREAS = 16;
export const MIN_POINTS = 3;
export const MAX_POINTS = 32;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export const kindLabel = (kind: string): string => AREA_KINDS.find((k) => k.kind === kind)?.label ?? kind;

/** areaProblem is what stops these areas from saving, said plainly, or null when they're fine. */
export function areaProblem(areas: Area[]): string | null {
  if (areas.length > MAX_AREAS) return `A camera can have at most ${MAX_AREAS} areas.`;
  const seen = new Set<string>();
  for (const a of areas) {
    const name = kindLabel(a.kind);
    if (!ID.test(a.id) || seen.has(a.id)) return `${name} has an id the server won't accept.`;
    seen.add(a.id);
    if (!AREA_KINDS.some((k) => k.kind === a.kind)) return `${name} isn't a kind of area Jarvis knows.`;
    if (a.points.length < MIN_POINTS) return `${name} needs at least ${MIN_POINTS} corners.`;
    if (a.points.length > MAX_POINTS) return `${name} has more than ${MAX_POINTS} corners.`;
    if (a.points.some(([x, y]) => !(x >= 0 && x <= 1 && y >= 0 && y <= 1))) return `${name} goes outside the picture.`;
  }
  return null;
}

/** newAreaId names a new area after its kind: "porch", then "porch-2", "porch-3"… */
export function newAreaId(kind: string, areas: Area[]): string {
  const ids = new Set(areas.map((a) => a.id));
  let id = kind;
  for (let n = 2; ids.has(id); n++) id = `${kind}-${n}`;
  return id;
}

/** toPicture turns a touch at (px, py) in a w×h view into picture coordinates, kept on the picture. */
export function toPicture(px: number, py: number, w: number, h: number): Point {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
  return [c(px / w), c(py / h)];
}

/** nearestPoint is the index of the point within radius px of a touch at (px, py), or -1. */
export function nearestPoint(points: Point[], px: number, py: number, w: number, h: number, radius: number): number {
  let best = -1;
  let bestD = radius * radius;
  points.forEach(([x, y], i) => {
    const d = (x * w - px) ** 2 + (y * h - py) ** 2;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/** contains is the server's hit test (even-odd rule): whether (x, y) is inside the area. */
export function contains(points: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** areaAt is the index of the topmost (last drawn) area holding (x, y), or -1. */
export function areaAt(areas: Area[], x: number, y: number): number {
  for (let i = areas.length - 1; i >= 0; i--) if (contains(areas[i].points, x, y)) return i;
  return -1;
}
