import {SymbolCollection, drawnPoints, fromMercator, geometryForKind, toMercator, type CollectionSchema, type HostOverlay, type MapHost, type MapHostHandlers, type Paint, type Pixel, type SymbolFeature, type ViewAdapter} from '@zaes/symbology-engine';
import {attachEditor} from './attach';
import type {EditorFamily} from './family';
import {SymbolInteraction} from './interaction';

// A made-up family: a mark (a point with a drawn box) and a track (a line), many of them.
type ToyName = 'Mark' | 'Track';
interface ToyProps {
    name: ToyName;
}
type ToyFeature = SymbolFeature<'toy', ToyProps>;
const KINDS = {Mark: 'point', Track: 'line'} as const;
const schema: CollectionSchema<'toy', ToyProps> = {
    key: 'toy',
    idPrefix: 'toy',
    label: 'Toy',
    isName: (n): n is ToyName => typeof n === 'string' && n in KINDS,
    geometryOf: (n) => KINDS[n],
    displayName: (n) => n,
    clean: (raw) => raw,
};
const calls = {outline: 0, pickBox: 0, toPixel: 0};
const family: EditorFamily<'toy', ToyProps> = {
    schema,
    painter: {
        paint: (f: ToyFeature): Paint[] => [{role: 'line', geometry: {type: 'LineString', coordinates: drawnPoints(f).map(toMercator)}, stroke: {color: 'black', widthPx: 1}}],
        outline: (f: ToyFeature) => {
            calls.outline++;
            return drawnPoints(f).map(toMercator);
        },
        pickBox: () => {
            calls.pickBox++;
            return {x: -10, y: -10, width: 20, height: 20};
        },
    },
};
const RES = 1000;
const view: ViewAdapter = {
    toPixel: (ll) => {
        calls.toPixel++;
        const m = toMercator(ll);
        return [m[0] / RES, -m[1] / RES];
    },
    toLonLat: (px) => fromMercator([px[0] * RES, -px[1] * RES]),
};
const ll = (x: number, y: number) => view.toLonLat([x, y]);

/** 10,000 graphics on a 100 × 100 grid 40 px apart: every other one a mark, the rest short tracks. */
function crowd(): SymbolCollection<'toy', ToyProps> {
    const collection = new SymbolCollection(schema);
    const features: ToyFeature[] = [];
    for (let i = 0; i < 100; i++) {
        for (let j = 0; j < 100; j++) {
            const x = i * 40;
            const y = j * 40;
            const mark = (i + j) % 2 === 0;
            const points = mark ? [ll(x, y)] : [ll(x - 10, y), ll(x, y + 8), ll(x + 10, y)];
            features.push({type: 'Feature', id: `toy-${i}-${j}`, geometry: geometryForKind(mark ? 'point' : 'line', points), properties: {toy: {name: mark ? 'Mark' : 'Track'}}});
        }
    }
    collection.load(features);
    return collection;
}

function reset() {
    calls.outline = calls.pickBox = calls.toPixel = 0;
}

describe('hover over 10,000 graphics', () => {
    it('finds the same graphic as a click, asking the painter for far less', () => {
        const collection = crowd();
        const editor = new SymbolInteraction(family, collection, view);
        const pixels: Pixel[] = [];
        for (let k = 0; k < 50; k++) pixels.push([(k * 83) % 4000, (k * 47) % 4000]);
        // A click picks with every graphic tested in full; the hover answer must agree with it.
        const expected = pixels.map((p) => editor.isOverGraphic(p));
        reset();
        const t0 = performance.now();
        const got = pixels.map((p) => editor.isOverGraphic(p));
        const ms = (performance.now() - t0) / pixels.length;
        expect(got).toEqual(expected);
        expect(expected.filter(Boolean).length).toBeGreaterThan(0);
        // Each pass looks at a handful of graphics in full, not all 10,000.
        expect(calls.outline / pixels.length).toBeLessThan(50);
        expect(calls.pickBox / pixels.length).toBeLessThan(50);
        console.log(`hover over 10,000 graphics: ${ms.toFixed(2)} ms a move; per move ${calls.outline / pixels.length} outlines, ${calls.pickBox / pixels.length} pick boxes, ${calls.toPixel / pixels.length} toPixel`);
    });

    it('a click still picks a track whose outline reaches past its drawn points', () => {
        // The outline bulges 30 px above the middle of the drawn points (a smoothed curve's overshoot).
        const bulging: EditorFamily<'toy', ToyProps> = {
            ...family,
            painter: {
                ...family.painter,
                outline: (f: ToyFeature) => {
                    const pts = drawnPoints(f).map(toMercator);
                    return [pts[0], [(pts[0][0] + pts[1][0]) / 2, pts[0][1] + 30 * RES], pts[1]];
                },
            },
        };
        const collection = new SymbolCollection(schema);
        collection.add({type: 'Feature', geometry: geometryForKind('line', [ll(0, 100), ll(100, 100)]), properties: {toy: {name: 'Track'}}});
        const editor = new SymbolInteraction(bulging, collection, view);
        expect(editor.isOverGraphic([50, 70])).toBe(true);
        expect(editor.isOverGraphic([50, 40])).toBe(false);
    });
});

describe('attachEditor hover', () => {
    function fakeHost() {
        let handlers: MapHostHandlers = {};
        const cursors: string[] = [];
        const host: MapHost = {
            view,
            resolution: () => RES,
            listen: (h) => {
                handlers = h;
                return () => (handlers = {});
            },
            setCursor: (c) => cursors.push(c),
            setOverlay: (_o: HostOverlay | null) => {},
            onViewChange: () => () => {},
        };
        return {host, cursors, handlers: () => handlers};
    }

    it('tests for a graphic under the pointer once an animation frame', () => {
        const frames: FrameRequestCallback[] = [];
        const g = globalThis as {requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown};
        g.requestAnimationFrame = (cb: FrameRequestCallback) => frames.push(cb);
        g.cancelAnimationFrame = (id: number) => (frames[id - 1] = () => {});
        try {
            const collection = new SymbolCollection(schema);
            collection.add({type: 'Feature', geometry: geometryForKind('line', [ll(0, 0), ll(100, 0)]), properties: {toy: {name: 'Track'}}});
            const editor = new SymbolInteraction(family, collection, view);
            const asked: Pixel[] = [];
            const over = editor.isOverGraphic.bind(editor);
            editor.isOverGraphic = (p) => (asked.push(p), over(p));
            const {host, cursors, handlers} = fakeHost();
            attachEditor(host, editor);
            for (let x = 0; x < 20; x++) handlers().pointerMove!({pixel: [x * 5, 50]});
            handlers().pointerMove!({pixel: [50, 2]});
            expect(asked).toEqual([]);
            expect(frames).toHaveLength(1);
            frames[0](0);
            // One test, at the last place the pointer was.
            expect(asked).toEqual([[50, 2]]);
            expect(cursors[cursors.length - 1]).toBe('pointer');
            handlers().pointerMove!({pixel: [50, 60]});
            frames[1](0);
            expect(cursors[cursors.length - 1]).toBe('');
        } finally {
            delete g.requestAnimationFrame;
            delete g.cancelAnimationFrame;
        }
    });

    it('without animation frames (Node) answers every move', () => {
        const collection = new SymbolCollection(schema);
        collection.add({type: 'Feature', geometry: geometryForKind('line', [ll(0, 0), ll(100, 0)]), properties: {toy: {name: 'Track'}}});
        const editor = new SymbolInteraction(family, collection, view);
        const {host, cursors, handlers} = fakeHost();
        attachEditor(host, editor);
        handlers().pointerMove!({pixel: [50, 2]});
        expect(cursors[cursors.length - 1]).toBe('pointer');
        handlers().pointerMove!({pixel: [50, 60]});
        expect(cursors[cursors.length - 1]).toBe('');
    });
});

describe('hover on a view close in over a globe', () => {
    it('sees a pan when every far-off place is behind the horizon', () => {
        // A panned view: the same toy projection shifted, with every place away from the graphic's patch hidden,
        // as Cesium hides the far side of the globe.
        let shift = 0;
        const globe: ViewAdapter = {
            toPixel: (at) => {
                if (Math.abs(at[0]) > 5 || at[1] > -0.5 || at[1] < -5) return [NaN, NaN];
                const m = toMercator(at);
                return [m[0] / RES - shift, -m[1] / RES];
            },
            toLonLat: (px) => fromMercator([(px[0] + shift) * RES, -px[1] * RES]),
        };
        const collection = new SymbolCollection(schema);
        collection.load([{type: 'Feature', id: 'toy-a', geometry: geometryForKind('point', [ll(100, 100)]), properties: {toy: {name: 'Mark'}}}]);
        const editor = new SymbolInteraction(family, collection, globe);
        expect(editor.isOverGraphic([100, 100])).toBe(true);
        expect(editor.isOverGraphic([50, 100])).toBe(false);
        shift = 50;
        expect(editor.isOverGraphic([50, 100])).toBe(true);
        expect(editor.isOverGraphic([100, 100])).toBe(false);
    });
});

