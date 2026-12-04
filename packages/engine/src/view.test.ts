import {walker} from './decorations';
import type {GlyphDef} from './glyph';
import {WORLD_WIDTH} from './mercator';
import type {Paint} from './paint';
import {paintAreaStyle, paintLineStyle, type LineStyleDef, type StyleContext} from './styles';
import {inSpans, visibleSlots, visibleSpans, type ViewExtent} from './view';
import {pushAll, minMax} from './arrays';

type P = [number, number];

const res = 1;
/** A straight line from x = 0 to x = 1,000,000 m along y = 0. */
const long = walker([[0, 0], [250_000, 0], [500_000, 0], [750_000, 0], [1_000_000, 0]]);
const ctx = (w = long, extent?: ViewExtent): StyleContext => ({walker: w, resolution: res, main: 'red', colors: {resolve: (c: string) => c, halo: 'white'}, lineWidth: 2, label: {size: 12, halo: 'white'}, extent});
const TICK: GlyphDef = {parts: [{d: 'M12 12V4', width: 1}]};
const key = (p: Paint) => JSON.stringify(p.geometry.coordinates);

describe('visibleSpans', () => {
    it('is everything with no extent, or when the view holds the whole path', () => {
        expect(visibleSpans(long, undefined, 0)).toBeNull();
        expect(visibleSpans(long, [-10, -10, 2_000_000, 10], 0)).toBeNull();
    });

    it('is the segments near the view, merged', () => {
        expect(visibleSpans(long, [300_000, -10, 400_000, 10], 0)).toEqual([[300_000, 400_000]]);
        expect(visibleSpans(long, [300_000, 1_000, 400_000, 2_000], 0)).toEqual([]);
        expect(visibleSpans(long, [300_000, 1_000, 400_000, 2_000], 1_000)).toEqual([[299_000, 401_000]]);
    });

    it('finds the path on another copy of the world', () => {
        expect(visibleSpans(long, [300_000 + WORLD_WIDTH, -10, 400_000 + WORLD_WIDTH, 10], 0)).toEqual([[300_000, 400_000]]);
        expect(visibleSpans(long, [300_000 - 2 * WORLD_WIDTH, -10, 400_000 - 2 * WORLD_WIDTH, 10], 0)).toEqual([[300_000, 400_000]]);
    });
});

describe('visibleSlots', () => {
    it('lists the slots whose mark falls in a span', () => {
        expect(visibleSlots(null, 10, 1)).toEqual([[0, 9]]);
        expect(visibleSlots([[2.6, 4.4]], 10, 1)).toEqual([[3, 3]]);
        expect(visibleSlots([[2, 5], [5.2, 7]], 10, 1)).toEqual([[2, 6]]);
        expect(visibleSlots([[2, 5]], 10, 1, 0.5, 1)).toEqual([[1, 5]]);
        expect(inSpans([[2, 5]], 6, 1)).toBe(true);
        expect(inSpans([[2, 5]], 6.5, 1)).toBe(false);
    });
});

describe('a style painted for a view', () => {
    const view: ViewExtent = [400_000, -500, 401_000, 500];

    it.each<[string, LineStyleDef]>([
        ['glyphs', {color: 'main', decorations: [{kind: 'glyph', glyph: TICK, spacingPx: 10}]}],
        ['ticks', {color: 'main', decorations: [{kind: 'ticks', spacingPx: 8, lengthPx: 6, side: 1}]}],
        ['a zigzag', {color: 'main', decorations: [{kind: 'zigzag', amplitudePx: 5, wavelengthPx: 8}]}],
        ['a wave', {color: 'main', decorations: [{kind: 'wave', amplitudePx: 4, wavelengthPx: 12}]}],
    ])('%s: only the marks near the view, each where the whole paint has it', (_, style) => {
        const whole = paintLineStyle(style, ctx());
        const clipped = paintLineStyle(style, ctx(long, view));
        const count = (ps: Paint[]) => ps.reduce((n, p) => n + (p.geometry.type === 'Point' ? 1 : p.geometry.coordinates.length), 0);
        // A million meters at 1 m/px: whole, tens of thousands of marks or points; for the view, a few hundred.
        expect(count(whole)).toBeGreaterThan(50_000);
        expect(count(clipped)).toBeLessThan(count(whole) / 50);
        // A glyph or tick laid for the view is one the whole paint laid too: nothing swims as the view pans.
        if (style.decorations?.[0].kind === 'glyph' || style.decorations?.[0].kind === 'ticks') {
            const all = new Set(whole.map(key));
            for (const p of clipped.filter((p) => p.role === 'decoration' || p.geometry.type !== 'LineString' || p.geometry.coordinates.length < 50)) expect(all.has(key(p))).toBe(true);
        }
        // Everything on screen is still drawn.
        const onScreen = (ps: Paint[]) => ps.flatMap((p) => (p.geometry.type === 'LineString' ? p.geometry.coordinates : [])).filter((c) => c[0] > view[0] && c[0] < view[2]).length;
        expect(onScreen(clipped)).toBeGreaterThanOrEqual(onScreen(whole) * 0.99);
    });

    it("an area's outline glyphs", () => {
        const ring: P[] = [[0, 0], [1_000_000, 0], [1_000_000, 1_000_000], [0, 1_000_000], [0, 0]];
        const style = {outlineGlyph: {glyph: TICK, spacingPx: 10}};
        const whole = paintAreaStyle(style, ctx(walker(ring)));
        const clipped = paintAreaStyle(style, ctx(walker(ring), view));
        expect(whole.length).toBeGreaterThan(300_000);
        expect(clipped.length).toBeLessThan(500);
    });
});

describe('array helpers', () => {
    it('take more items than a call takes arguments', () => {
        expect(pushAll([], new Array<number>(400_000).fill(1))).toHaveLength(400_000);
        expect(minMax(Array.from({length: 400_000}, (_, i) => 1 - i))).toEqual([-399_998, 1]);
    });
});
