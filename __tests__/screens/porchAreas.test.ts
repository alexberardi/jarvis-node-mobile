import {
  type Area,
  areaAt,
  areaProblem,
  contains,
  nearestPoint,
  newAreaId,
  toPicture,
} from '../../src/screens/Devices/porchAreas';

const square = (id: string, kind = 'porch', x0 = 0.1, x1 = 0.5): Area => ({
  id,
  kind,
  points: [[x0, 0.1], [x1, 0.1], [x1, 0.5], [x0, 0.5]],
});

describe('contains (the server hit test)', () => {
  it('is inside and outside a square', () => {
    const { points } = square('a');
    expect(contains(points, 0.3, 0.3)).toBe(true);
    expect(contains(points, 0.6, 0.3)).toBe(false);
    expect(contains(points, 0.3, 0.05)).toBe(false);
  });

  it('uses the even-odd rule on a self-crossing outline, as the server does', () => {
    const bow: Area['points'] = [[0, 0], [1, 1], [1, 0], [0, 1]];
    expect(contains(bow, 0.9, 0.5)).toBe(true);
    expect(contains(bow, 0.5, 0.1)).toBe(false);
  });

  it('picks the topmost area at a point', () => {
    const areas = [square('a'), square('b', 'path', 0.3, 0.9)];
    expect(areaAt(areas, 0.4, 0.3)).toBe(1);
    expect(areaAt(areas, 0.2, 0.3)).toBe(0);
    expect(areaAt(areas, 0.95, 0.95)).toBe(-1);
  });
});

describe('areaProblem (the server limits)', () => {
  it('accepts good areas, every kind included', () => {
    expect(areaProblem([])).toBeNull();
    expect(areaProblem(['porch', 'path', 'driveway', 'curb', 'street', 'bin'].map((k) => square(k, k)))).toBeNull();
  });

  it('refuses too many areas', () => {
    expect(areaProblem(Array.from({ length: 17 }, (_, i) => square(`a${i}`)))).toMatch(/at most 16/);
    expect(areaProblem(Array.from({ length: 16 }, (_, i) => square(`a${i}`)))).toBeNull();
  });

  it('refuses too few and too many corners', () => {
    expect(areaProblem([{ id: 'a', kind: 'porch', points: [[0, 0], [1, 0]] }])).toBe('Porch needs at least 3 corners.');
    const many = Array.from({ length: 33 }, (_, i) => [i / 33, 0.5] as [number, number]);
    expect(areaProblem([{ id: 'a', kind: 'porch', points: many }])).toMatch(/more than 32/);
    expect(areaProblem([{ id: 'a', kind: 'porch', points: many.slice(1) }])).toBeNull();
  });

  it('refuses bad and repeated ids, unknown kinds and points off the picture', () => {
    expect(areaProblem([square('has space')])).toMatch(/id/);
    expect(areaProblem([square('x'.repeat(41))])).toMatch(/id/);
    expect(areaProblem([square('a'), square('a')])).toMatch(/id/);
    expect(areaProblem([square('a', 'garden')])).toMatch(/kind/);
    expect(areaProblem([square('a', 'porch', 0.1, 1.2)])).toMatch(/outside/);
    expect(areaProblem([{ id: 'a', kind: 'porch', points: [[NaN, 0], [1, 0], [1, 1]] }])).toMatch(/outside/);
  });
});

describe('editing helpers', () => {
  it('names a new area after its kind, without clashing', () => {
    expect(newAreaId('bin', [])).toBe('bin');
    expect(newAreaId('bin', [square('bin'), square('bin-2')])).toBe('bin-3');
  });

  it('turns a touch into picture coordinates, kept on the picture', () => {
    expect(toPicture(100, 75, 400, 300)).toEqual([0.25, 0.25]);
    expect(toPicture(-5, 400, 400, 300)).toEqual([0, 1]);
  });

  it('finds the corner under a finger', () => {
    const { points } = square('a');
    expect(nearestPoint(points, 45, 35, 400, 300, 24)).toBe(0); // corner 0 sits at (40, 30)
    expect(nearestPoint(points, 200, 100, 400, 300, 24)).toBe(-1);
  });
});
