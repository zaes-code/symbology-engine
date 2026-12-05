import {boundsOf, estimateTextHeight, estimateTextWidth, pointInRing, walker} from './decorations';
import {GLYPH_PX, paintGlyph, type GlyphDef} from './glyph';
import type {Paint} from './paint';
import {paintAreaStyle} from './styles';

type P = [number, number];

// A pattern glyph with a filled ring, a dashed stroke and a letter.
const MARK: GlyphDef<'ink'> = {
    box: 12,
    parts: [
        {d: 'M2,2 L10,2 L10,10 Z', fill: 'ink'},
        {d: 'M1,11 L11,11', stroke: 'main', dash: [1, 1]},
        {text: 'K', x: 6, y: 6, size: 5},
    ],
};
const ctx = (ring: P[], resolution: number) => ({walker: walker(ring), resolution, main: 'red', colors: {resolve: (c: string) => (c === 'ink' ? 'blue' : c), halo: 'white'}, lineWidth: 2, label: {size: 12, halo: 'white'}});

/** Pattern and dot marks as a point-in-ring test per grid point and per corner of a mark's ink places them, no ring vertex inside its ink. */
function reference(ring: P[], resolution: number, spacingPx: number, dots: boolean, aligned: boolean): Paint[] {
    const grid = (spacing: number, al: boolean) => {
        const [x0, y0, x1, y1] = boundsOf(ring);
        let s = spacing;
        while (((x1 - x0) / s) * ((y1 - y0) / s) > 800) s *= 1.5;
        for (;; s *= 1.1) {
            const out: P[] = [];
            let row = 0;
            for (let y = y0 + s / 2; y < y1; y += s, row++) {
                for (let x = x0 + (row % 2 && !al ? s : s / 2); x < x1; x += s) if (pointInRing([x, y], ring)) out.push([x, y]);
            }
            if (out.length <= 400) return out;
        }
    };
    const out: Paint[] = [];
    if (dots) {
        for (const p of grid(spacingPx * resolution, aligned)) {
            const r = 1.5 * resolution;
            const circle: P[] = [];
            for (let i = 0; i <= 8; i++) circle.push([p[0] + r * Math.cos((i * Math.PI) / 4), p[1] + r * Math.sin((i * Math.PI) / 4)]);
            out.push({role: 'decoration', geometry: {type: 'Polygon', coordinates: [circle]}, fill: {color: 'blue'}});
        }
        return out;
    }
    // The ink box: every mark's coordinates, strokes padded by half their width, text by its estimated size
    // (both in screen pixels, `resolution` map units each).
    const xs: number[] = [];
    const ys: number[] = [];
    for (const m of paintGlyph(MARK, {at: [0, 0], resolution, main: 'red', colors: ctx(ring, resolution).colors})) {
        const g = m.geometry;
        if (g.type === 'Point') {
            if (!m.text) continue;
            const [w, h] = [(estimateTextWidth(m.text.text, m.text.sizePx) / 2) * resolution, (estimateTextHeight(m.text.text, m.text.sizePx) / 2) * resolution];
            xs.push(g.coordinates[0] - w, g.coordinates[0] + w);
            ys.push(g.coordinates[1] - h, g.coordinates[1] + h);
            continue;
        }
        const pad = m.stroke ? (m.stroke.widthPx / 2) * resolution : 0;
        for (const [x, y] of g.type === 'LineString' ? g.coordinates : (g.coordinates as P[][]).flat()) xs.push(x - pad, x + pad), ys.push(y - pad, y + pad);
    }
    const [ix0, ix1, iy0, iy1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    for (const p of grid(spacingPx * resolution, false)) {
        const [x0, y0, x1, y1] = [p[0] + ix0, p[1] + iy0, p[0] + ix1, p[1] + iy1];
        if (![[x0, y0], [x1, y0], [x1, y1], [x0, y1]].every((c) => pointInRing(c as P, ring))) continue;
        if (ring.some(([vx, vy]) => vx > x0 && vx < x1 && vy > y0 && vy < y1)) continue;
        out.push(...paintGlyph(MARK, {at: p, resolution, main: 'red', colors: ctx(ring, resolution).colors}));
    }
    return out;
}

/** A seeded star-shaped ring: concave, its vertices often level with grid rows. */
function star(seed: number): P[] {
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = 4 + Math.floor(rnd() * 20);
    const cx = rnd() * 2e6 - 1e6;
    const cy = rnd() * 2e6 - 1e6;
    const r = 50 + rnd() * 5e4;
    const ring: P[] = Array.from({length: n}, (_, i) => {
        const a = (i / n) * 2 * Math.PI;
        const rr = r * (0.3 + rnd());
        // Some vertices on round numbers, so rows and corners meet them exactly.
        return [Math.round(cx + rr * Math.cos(a)), rnd() < 0.3 ? Math.round(cy) : cy + rr * Math.sin(a)];
    });
    return [...ring, ring[0]];
}

describe('area patterns', () => {
    it('place the same marks as a point-in-ring test per grid point and per corner', () => {
        let marks = 0;
        for (let seed = 1; seed <= 150; seed++) {
            const ring = star(seed);
            const [x0, , x1] = boundsOf(ring);
            for (const res of [(x1 - x0) / 300, (x1 - x0) / 80, (x1 - x0) / 20]) {
                const pattern = paintAreaStyle<'ink'>({outline: null, pattern: {glyph: MARK, spacingPx: 14}}, ctx(ring, res));
                expect(JSON.stringify(pattern)).toBe(JSON.stringify(reference(ring, res, 14, false, false)));
                marks += pattern.length;
                for (const aligned of [false, true]) {
                    const dots = paintAreaStyle<'ink'>({outline: null, dots: {color: 'ink', radiusPx: 1.5, spacingPx: 6, aligned}}, ctx(ring, res));
                    expect(JSON.stringify(dots)).toBe(JSON.stringify(reference(ring, res, 6, true, aligned)));
                }
            }
        }
        expect(marks).toBeGreaterThan(10_000);
    });

    it('leave out a mark a concave corner reaches into between its probes', () => {
        const half = 12 * GLYPH_PX * 0.5;
        const style = {outline: null, pattern: {glyph: MARK, spacingPx: 20}} as const;
        const at = (paints: Paint[]) => paints.filter((p) => p.text).map((p) => p.geometry.coordinates as unknown as P);
        // A mark in the middle of a plain square...
        const square: P[] = [[0, 0], [400, 0], [400, 400], [0, 400], [0, 0]];
        const [mx, my] = at(paintAreaStyle<'ink'>(style, ctx(square, 1))).reduce((a, b) => (Math.hypot(b[0] - 200, b[1] - 200) < Math.hypot(a[0] - 200, a[1] - 200) ? b : a));
        // ...and a narrow notch up from the bottom edge whose tip is inside that mark's ink, between
        // the corners the inside test probes.
        const tip: P = [mx, my + half * 0.5];
        const notched: P[] = [[0, 0], [400, 0], [400, 400], [mx + 4, 400], tip, [mx - 4, 400], [0, 400], [0, 0]];
        const marks = at(paintAreaStyle<'ink'>(style, ctx(notched, 1)));
        expect(marks.length).toBeGreaterThan(50);
        expect(marks.some(([x, y]) => Math.abs(x - mx) < 1 && Math.abs(y - my) < 1)).toBe(false);
    });

    it('keep a symbol that fills its box to the corners inside the ring', () => {
        const BERG: GlyphDef<'ink'> = {box: 3, parts: [{d: 'M0 3L1.5 0L3 3Z', fill: 'ink', stroke: 'none'}]};
        let marks = 0;
        for (let seed = 1; seed <= 150; seed++) {
            const ring = star(seed);
            const [x0, , x1] = boundsOf(ring);
            const res = (x1 - x0) / 120;
            for (const m of paintAreaStyle<'ink'>({outline: null, pattern: {glyph: BERG, spacingPx: 8}}, ctx(ring, res))) {
                for (const v of (m.geometry.coordinates as P[][])[0]) expect(pointInRing(v, ring), `seed ${seed}`).toBe(true);
                marks++;
            }
        }
        expect(marks).toBeGreaterThan(1000);
    });

    it('keep marks clear of the stroke of a drawn outline, not only its centre line', () => {
        const BERG: GlyphDef<'ink'> = {box: 3, parts: [{d: 'M0 3L1.5 0L3 3Z', fill: 'ink', stroke: 'none'}]};
        const toSegment = ([px, py]: P, [ax, ay]: P, [bx, by]: P) => {
            const [dx, dy] = [bx - ax, by - ay];
            const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
        };
        let marks = 0;
        for (let seed = 1; seed <= 150; seed++) {
            const ring = star(seed);
            const [x0, , x1] = boundsOf(ring);
            const res = (x1 - x0) / 120;
            const paints = paintAreaStyle<'ink'>({outline: {color: 'main', widthPx: 4}, pattern: {glyph: BERG, spacingPx: 8}}, ctx(ring, res));
            for (const m of paints.filter((p) => p.geometry.type === 'Polygon')) {
                for (const v of (m.geometry.coordinates as P[][])[0]) {
                    const nearest = Math.min(...ring.slice(1).map((b, i) => toSegment(v, ring[i], b)));
                    expect(nearest / res, `seed ${seed}`).toBeGreaterThanOrEqual(2);
                }
                marks++;
            }
        }
        expect(marks).toBeGreaterThan(500);
    });

    it('keep a letter inside the ring as far as its estimated size reaches', () => {
        const QUERY: GlyphDef<'ink'> = {box: 5, parts: [{text: '?', x: 2.5, y: 2.5, size: 4.7, halo: false}]};
        let marks = 0;
        for (let seed = 1; seed <= 150; seed++) {
            const ring = star(seed);
            const [x0, , x1] = boundsOf(ring);
            const res = (x1 - x0) / 120;
            for (const m of paintAreaStyle<'ink'>({outline: null, pattern: {glyph: QUERY, spacingPx: 10}}, ctx(ring, res))) {
                const [x, y] = m.geometry.coordinates as unknown as P;
                const [w, h] = [(estimateTextWidth('?', m.text!.sizePx) / 2) * res, (estimateTextHeight('?', m.text!.sizePx) / 2) * res];
                for (const c of [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]]) expect(pointInRing(c as P, ring), `seed ${seed}`).toBe(true);
                marks++;
            }
        }
        expect(marks).toBeGreaterThan(500);
    });

    it('cover the whole area, and the whole view, when there are more marks than the cap', () => {
        // A square whose grid has between one and two times the cap inside it, and a view inside a far
        // larger one at street zoom: the marks reach the top as well as the bottom.
        const square: P[] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]];
        const big: P[] = [[-1e6, -1e6], [1e6, -1e6], [1e6, 1e6], [-1e6, 1e6], [-1e6, -1e6]];
        const view: [number, number, number, number] = [-800, -500, 800, 500];
        for (const [ring, extent, top, bottom] of [
            [square, undefined, 1000, 0],
            [big, view, 500, -500],
        ] as const) {
            const paints = paintAreaStyle<'ink'>({outline: null, dots: {color: 'ink', radiusPx: 1.5, spacingPx: 20}}, {...ctx(ring as P[], 1), extent});
            const ys = paints.map((p) => (p.geometry.coordinates as P[][])[0][0][1]);
            expect(paints.length).toBeGreaterThan(300);
            expect(paints.length).toBeLessThanOrEqual(400);
            expect(Math.max(...ys)).toBeGreaterThan(top - (top - bottom) * 0.1);
            expect(Math.min(...ys)).toBeLessThan(bottom + (top - bottom) * 0.1);
        }
    });

    it('give each mark its own geometry and style objects', () => {
        const ring: P[] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]];
        const paints = paintAreaStyle<'ink'>({outline: null, pattern: {glyph: MARK, spacingPx: 20}}, ctx(ring, 1));
        const lines = paints.filter((p) => p.geometry.type === 'LineString');
        expect(lines.length).toBeGreaterThan(1);
        (lines[0].stroke!.dashPx as number[])[0] = 99;
        (lines[0].geometry.coordinates as P[])[0][0] = -1;
        expect(lines[1].stroke!.dashPx![0]).not.toBe(99);
        expect(new Set(paints.map((p) => p.fill ?? p.stroke ?? p.text)).size).toBe(paints.length);
    });
});
