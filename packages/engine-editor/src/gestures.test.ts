import {SymbolCollection, drawnPoints, fromMercator, toMercator, type CollectionSchema, type HostOverlay, type MapHost, type MapHostHandlers, type Paint, type Pixel, type SymbolFeature, type ViewAdapter} from '@zaes/symbology-engine';
import {attachEditor} from './attach';
import type {EditorFamily} from './family';
import {SymbolInteraction, type EditorOptions} from './interaction';

// A made-up family: a pin that turns, a fence (a line) and a zone (an area).
type ToyName = 'Pin' | 'Fence' | 'Zone';
interface ToyProps {
    name: ToyName;
    angle?: number;
}
type ToyFeature = SymbolFeature<'toy', ToyProps>;
const KINDS = {Pin: 'point', Fence: 'line', Zone: 'area'} as const;
const schema: CollectionSchema<'toy', ToyProps> = {
    key: 'toy',
    idPrefix: 'toy',
    label: 'Toy',
    isName: (n): n is ToyName => typeof n === 'string' && n in KINDS,
    geometryOf: (n) => KINDS[n],
    displayName: (n) => n,
    clean: (raw) => raw,
};
const family: EditorFamily<'toy', ToyProps> = {
    schema,
    painter: {
        paint: (f: ToyFeature): Paint[] => [{role: 'line', geometry: {type: 'LineString', coordinates: drawnPoints(f).map(toMercator)}, stroke: {color: 'black', widthPx: 1}}],
        outline: (f: ToyFeature) => {
            const pts = drawnPoints(f).map(toMercator);
            return f.geometry.type === 'Polygon' ? [...pts, pts[0]] : pts;
        },
    },
    rotation: (name) =>
        name === 'Pin'
            ? {get: (p) => p.angle, set: (d) => ({angle: d}), tip: (a, d, res) => [a[0] + Math.sin((d * Math.PI) / 180) * 30 * res, a[1] + Math.cos((d * Math.PI) / 180) * 30 * res]}
            : undefined,
};
const RES = 1000;
/** A flat view with sky: everything above y = -500 on the screen has no ground under it, as on a tilted globe. */
const view: ViewAdapter = {
    toPixel: (ll) => {
        const m = toMercator(ll);
        return [m[0] / RES, -m[1] / RES];
    },
    toLonLat: (px) => (px[1] < -500 ? [NaN, NaN] : fromMercator([px[0] * RES, -px[1] * RES])),
};
const SKY: Pixel = [50, -600];
const at = (x: number, y: number) => ({pixel: [x, y] as Pixel});
const px = (ll: readonly number[]) => view.toPixel(ll as [number, number]).map((v) => Math.round(v));
function setup(options: EditorOptions<ToyFeature> = {}) {
    const collection = new SymbolCollection(schema);
    const editor = new SymbolInteraction(family, collection, view, options);
    return {collection, editor};
}
type Editor = SymbolInteraction<'toy', ToyProps>;
const click = (editor: Editor, x: number, y: number) => {
    editor.pointerDown(at(x, y));
    editor.pointerUp(at(x, y));
};
function draw(editor: Editor, name: ToyName, points: number[][]): string {
    editor.startDrawing(name);
    for (const [x, y] of points) click(editor, x, y);
    // A point is finished by its click.
    return KINDS[name] === 'point' ? editor.selectedId! : editor.finishDrawing()!;
}
const allFinite = (f: ToyFeature | undefined) => JSON.stringify(f!.geometry.coordinates).match(/null|NaN/) === null;

describe('a step over the sky is skipped', () => {
    it('dragging a vertex over the sky leaves it where it last was', () => {
        const {collection, editor} = setup();
        const id = draw(editor, 'Fence', [[0, 0], [100, 0]]);
        editor.pointerDown(at(100, 0));
        editor.pointerMove(at(100, 20));
        editor.pointerMove({pixel: SKY});
        editor.pointerUp({pixel: SKY});
        expect(allFinite(collection.get(id))).toBe(true);
        expect(px(drawnPoints(collection.get(id)!)[1])).toEqual([100, 20]);
    });

    it('dragging a whole graphic over the sky leaves it where it last was', () => {
        const {collection, editor} = setup();
        const id = draw(editor, 'Fence', [[0, 0], [100, 0]]);
        editor.pointerDown(at(25, 0));
        editor.pointerMove(at(25, 10));
        editor.pointerMove({pixel: SKY});
        editor.pointerUp({pixel: SKY});
        expect(allFinite(collection.get(id))).toBe(true);
        expect(px(drawnPoints(collection.get(id)!)[0])).toEqual([0, 10]);
    });

    it('dragging a point over the sky, and turning it toward the sky, change nothing', () => {
        const {collection, editor} = setup();
        const id = draw(editor, 'Pin', [[100, 100]]);
        editor.pointerDown(at(100, 100));
        editor.pointerMove({pixel: SKY});
        editor.pointerUp({pixel: SKY});
        expect(px(drawnPoints(collection.get(id)!)[0])).toEqual([100, 100]);
        // The rotate handle is 30 px north of the pin.
        editor.pointerDown(at(100, 70));
        editor.pointerMove({pixel: SKY});
        editor.pointerUp({pixel: SKY});
        expect(collection.get(id)!.properties.toy.angle).toBeUndefined();
    });

    it('a click on the sky adds no point to a graphic being drawn, and the rubber band stays', () => {
        const {collection, editor} = setup();
        editor.startDrawing('Fence');
        click(editor, 0, 0);
        editor.pointerMove(at(40, 0));
        editor.pointerMove({pixel: SKY});
        click(editor, SKY[0], SKY[1]);
        click(editor, 100, 0);
        const id = editor.finishDrawing()!;
        expect(drawnPoints(collection.get(id)!).map(px)).toEqual([[0, 0], [100, 0]]);
    });

    it('a point inserted on the sky is not inserted', () => {
        const {collection, editor} = setup();
        const sky: ViewAdapter = {...view, toLonLat: (p) => (p[0] === 50 && p[1] === 0 ? [NaN, NaN] : view.toLonLat(p))};
        const id = draw(editor, 'Fence', [[0, 0], [100, 0]]);
        editor.setView(sky);
        click(editor, 50, 0);
        expect(drawnPoints(collection.get(id)!)).toHaveLength(2);
        expect(allFinite(collection.get(id))).toBe(true);
    });

    it('a nudge or a copy that cannot be measured does nothing', () => {
        const {collection, editor} = setup();
        const id = draw(editor, 'Fence', [[0, -495], [100, -495]]);
        expect(editor.nudgeSelected(0, -10)).toBe(false);
        expect(editor.duplicateSelected(-10)).toBeNull();
        expect(collection.list()).toHaveLength(1);
        expect(px(drawnPoints(collection.get(id)!)[0])).toEqual([0, -495]);
    });
});

describe('allow.move: false holds a point still', () => {
    it('shows no location handle and does not drag the point by it', () => {
        const {collection, editor} = setup({allow: {move: false}});
        const id = draw(editor, 'Pin', [[100, 100]]);
        expect(editor.overlay().handles.filter((h) => h.kind === 'vertex')).toEqual([]);
        editor.pointerDown(at(100, 100));
        editor.pointerMove(at(150, 150));
        editor.pointerUp(at(150, 150));
        expect(px(drawnPoints(collection.get(id)!)[0])).toEqual([100, 100]);
    });

    it('with move allowed and reshape forbidden, drags the point by its location, vetted as a move', () => {
        const actions: string[] = [];
        const {collection, editor} = setup({allow: {reshape: false}, beforeChange: (c) => (actions.push(c.action), true)});
        const id = draw(editor, 'Pin', [[100, 100]]);
        expect(editor.overlay().handles.filter((h) => h.kind === 'vertex')).toHaveLength(1);
        editor.pointerDown(at(100, 100));
        editor.pointerMove(at(150, 150));
        editor.pointerUp(at(150, 150));
        expect(px(drawnPoints(collection.get(id)!)[0])).toEqual([150, 150]);
        expect(actions.slice(1)).toEqual(['move']);
    });
});

describe('closing an area on its first point', () => {
    it('keeps no second copy of the first point', () => {
        const {collection, editor} = setup();
        const id = draw(editor, 'Zone', [[0, 0], [100, 0], [100, 100], [1, 1]]);
        expect(drawnPoints(collection.get(id)!).map(px)).toEqual([[0, 0], [100, 0], [100, 100]]);
        expect((collection.get(id)!.geometry.coordinates as number[][][])[0]).toHaveLength(4);
    });

    it('a line ending where it began keeps both ends', () => {
        const {collection, editor} = setup();
        const id = draw(editor, 'Fence', [[0, 0], [100, 0], [100, 100], [0, 0]]);
        expect(drawnPoints(collection.get(id)!)).toHaveLength(4);
    });
});

describe('detaching mid-gesture', () => {
    it('ends the drag: the editor is idle and the change is committed', () => {
        let handlers: MapHostHandlers = {};
        const host: MapHost = {
            view,
            resolution: () => RES,
            listen: (h) => ((handlers = h), () => (handlers = {})),
            setCursor: () => {},
            setOverlay: (_o: HostOverlay | null) => {},
            onViewChange: () => () => {},
        };
        const {editor} = setup();
        draw(editor, 'Fence', [[0, 0], [100, 0]]);
        const commits: string[] = [];
        editor.subscribe((e) => e.type === 'commit' && commits.push(e.type));
        const detach = attachEditor(host, editor);
        handlers.pointerDown!(at(100, 0));
        handlers.pointerMove!(at(100, 30));
        expect(editor.mode).toBe('dragVertex');
        detach();
        expect(editor.mode).toBe('idle');
        expect(commits).toHaveLength(1);
    });
});
