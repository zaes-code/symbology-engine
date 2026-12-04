import {describe, expect, it} from 'vitest';
import {
    SymbolCollection,
    dashRuns,
    glyphsAlong,
    labelAnchorInRing,
    paintAreaStyle,
    paintGlyph,
    paintLineStyle,
    paintsToGeoJSON,
    ringInteriorPoint,
    toMercator,
    uprightAngle,
    walker,
    type CollectionSchema,
    type GlyphDef,
    type Paint,
    type StyleContext,
} from './index.js';
import {pathCacheSize} from './glyph.js';

type Props = {name: string};
const schema: CollectionSchema<'toy', Props> = {
    key: 'toy',
    idPrefix: 'toy',
    label: 'toy',
    isName: (n: unknown): n is string => typeof n === 'string',
    geometryOf: (n) => (n === 'area' ? 'area' : n === 'line' ? 'line' : 'point'),
    displayName: (n) => n,
    clean: (p) => p,
};
const colors = {resolve: (c: string) => c, halo: '#fff'};
const ctxFor = (path: [number, number][], resolution = 1, rotation?: number): StyleContext => ({
    walker: walker(path),
    resolution,
    main: '#000',
    colors,
    lineWidth: 2,
    label: {size: 12, halo: '#fff'},
    ...(rotation !== undefined ? {rotation} : {}),
});

describe('degenerate geometry', () => {
    it('skips an area or a line whose points coincide, and keeps good ones', () => {
        const c = new SymbolCollection(schema);
        const same = [10, 10];
        const r = c.load({
            type: 'FeatureCollection',
            features: [
                {type: 'Feature', properties: {toy: {name: 'area'}}, geometry: {type: 'Polygon', coordinates: [[same, same, same, same]]}},
                {type: 'Feature', properties: {toy: {name: 'line'}}, geometry: {type: 'LineString', coordinates: [same, same]}},
                {type: 'Feature', properties: {toy: {name: 'area'}}, geometry: {type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]]}},
            ],
        });
        expect(r.loaded).toHaveLength(1);
        expect(r.skipped.map((s) => s.reason)).toEqual(['has degenerate geometry (its points coincide)', 'has degenerate geometry (its points coincide)']);
    });

    it('paints an area with no extent as nothing, with centered text or a glyph, without throwing', () => {
        const p = toMercator([10, 10]);
        const ctx = ctxFor([p, p, p, p]);
        expect(paintAreaStyle({fill: {color: 'main'}}, ctx, {text: 'X'})).toEqual([]);
        expect(paintAreaStyle({centerGlyph: {parts: [{circle: [12, 12, 5]}]}}, ctx)).toEqual([]);
    });

    it('anchors no label in a ring with no area, and finds an interior point anyway', () => {
        expect(labelAnchorInRing([[1, 1], [1, 1], [1, 1], [1, 1]], 5, 5)).toEqual({at: [1, 1], scale: 0});
        expect(labelAnchorInRing([[0, 0], [5, 0], [10, 0], [0, 0]], 5, 5).scale).toBe(0);
        expect(ringInteriorPoint([])).toEqual([0, 0]);
        expect(ringInteriorPoint([[2, 3], [2, 3], [2, 3], [2, 3]])).toEqual([2, 3]);
    });

    it('refuses a point off the globe in setPoints', () => {
        const c = new SymbolCollection(schema);
        const [id] = c.load({type: 'Feature', properties: {toy: {name: 'line'}}, geometry: {type: 'LineString', coordinates: [[0, 0], [1, 1]]}}).loaded;
        const before = JSON.stringify(c.get(id)?.geometry);
        c.setPoints(id, [[0, 0], [NaN, NaN]]);
        expect(JSON.stringify(c.get(id)?.geometry)).toBe(before);
    });
});

describe('styles with a zero spacing', () => {
    it('draws a wave of wavelength 0 as the plain line', () => {
        const out = paintLineStyle({color: 'main', decorations: [{kind: 'wave', amplitudePx: 4, wavelengthPx: 0}]} as never, ctxFor([[0, 0], [1000, 0]]));
        expect(out.length).toBeGreaterThan(0);
    });
    it('draws no dots for a dot spacing of 0', () => {
        const out = paintAreaStyle({dots: {color: 'main', spacingPx: 0, radiusPx: 2}}, ctxFor([[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]));
        expect(out.filter((p) => p.role === 'decoration')).toEqual([]);
    });
});

describe('dashes', () => {
    it('keeps the dots of a dotted line (dashes of no length)', () => {
        const runs = dashRuns([[0, 0], [100, 0]], [0, 10], 1);
        expect(runs).toHaveLength(10);
        for (const r of runs) expect(r[1][0] - r[0][0]).toBeCloseTo(0.01, 6);
    });

    it('cuts a long line into runs in linear time, with the same runs', () => {
        const path: [number, number][] = Array.from({length: 2001}, (_, i) => [i * 500, (i % 2) * 50]);
        const t0 = performance.now();
        const runs = dashRuns(path, [8, 6], 1);
        const ms = performance.now() - t0;
        // Every run lies on the path: its inner points are path vertices, in order.
        expect(runs.length).toBeGreaterThan(70000);
        for (const r of runs.slice(0, 200)) for (let i = 1; i < r.length - 1; i++) expect(path.some((p) => p[0] === r[i][0] && p[1] === r[i][1])).toBe(true);
        expect(ms).toBeLessThan(150);
    });
});

describe('glyphs', () => {
    it('keeps the dash of a part that is both filled and dashed', () => {
        const g: GlyphDef = {box: 20, parts: [{d: 'M2 2 L18 2 L18 18 L2 18 Z', fill: 'yellow', stroke: 'main', width: 2, dash: [3, 3]}]};
        const [p] = paintGlyph(g, {at: [0, 0], resolution: 1, main: '#000', colors});
        expect(p.geometry.type).toBe('Polygon');
        expect(p.stroke?.dashPx?.length).toBe(2);
    });

    it('keeps a bounded cache of parsed paths', () => {
        for (let i = 0; i < 2500; i++) paintGlyph({box: 20, parts: [{d: `M0 0 L${i} 1`}]}, {at: [0, 0], resolution: 1, main: '#000', colors});
        expect(pathCacheSize()).toBeLessThanOrEqual(2000);
    });

    it('reads upright on the screen of a turned view', () => {
        const g: GlyphDef = {box: 20, parts: [{text: 'A', x: 10, y: 10, size: 10}]};
        const rot = (ps: Paint[]) => ps.map((p) => p.text?.rotation ?? NaN)[0];
        const east = ctxFor([[0, 0], [1000, 0]]);
        // A line running east, on a view turned half round: leftward on the screen, so turned over.
        expect(rot(glyphsAlong(g, 0, 'middle', east, true))).toBeCloseTo(0);
        expect(Math.abs(rot(glyphsAlong(g, 0, 'middle', {...east, rotation: Math.PI}, true)))).toBeCloseTo(Math.PI);
        expect(uprightAngle([1, 0], Math.PI)).toBeCloseTo(-Math.PI);
        expect(uprightAngle([-1, 0])).toBeCloseTo(0);
    });
});

describe('marks as GeoJSON', () => {
    it('keeps a shape across ±180 continuous, shifted into the world, and folds a point', () => {
        const line: Paint = {role: 'line', geometry: {type: 'LineString', coordinates: [toMercator([179, 0]), toMercator([181, 0])]}, stroke: {color: '#000', widthPx: 2, cap: 'butt'}};
        const far: Paint = {role: 'line', geometry: {type: 'LineString', coordinates: [toMercator([181, 0]), toMercator([183, 0])]}, stroke: {color: '#000', widthPx: 2}};
        const label: Paint = {role: 'label', geometry: {type: 'Point', coordinates: toMercator([190, 5])}, text: {text: 'X', color: '#000', sizePx: 12, haloColor: '#fff', rotation: 0, haloPx: 0}};
        const fc = paintsToGeoJSON([line, far, label]);
        const xs = (i: number) => (fc.features[i].geometry as {coordinates: number[][]}).coordinates.map((c) => Math.round(c[0]));
        expect(xs(0)).toEqual([179, 181]);
        expect(xs(1)).toEqual([-179, -177]);
        expect(Math.round((fc.features[2].geometry as {coordinates: number[]}).coordinates[0])).toBe(-170);
        expect(fc.features[0].properties?.['stroke-linecap']).toBe('butt');
        expect(fc.features[2].properties?.['text-halo-width']).toBe(0);
    });
});
