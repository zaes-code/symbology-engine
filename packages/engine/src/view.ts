/**
 * # What of a path is on screen
 *
 * Decoration is screen-sized, so a line's marks grow in number as the map zooms in: a 2,000 km front
 * at street zoom is hundreds of thousands of pips, nearly all of them off screen. A renderer passes
 * the part of the map it shows as {@link PaintContext.extent}; a painter walks only the stretches of
 * its path near it ({@link visibleSpans}) and lays its marks in those stretches alone
 * ({@link visibleSlots}). The marks it does lay stand exactly where they would on the whole path —
 * slots are counted from the path's start — so nothing swims as the view pans.
 *
 * Paths are in continuous longitude (they may run past ±180°), and a view may show another copy of
 * the world, so a stretch is near the view when it is near any copy of it.
 */

import type {PathWalker} from './decorations.js';
import {WORLD_WIDTH} from './mercator.js';

/** A rectangle of the map in EPSG:3857 meters: [minX, minY, maxX, maxY]. */
export type ViewExtent = readonly [number, number, number, number];

/** Stretches of a path, as distances along it: [from, to], in order and not overlapping. */
export type Spans = readonly (readonly [number, number])[];

/**
 * The stretches of `w` that come within `margin` meters of `extent` (on any copy of the world), or
 * `null` when every part does, or there is no extent: then everything is drawn, as before.
 */
export function visibleSpans(w: PathWalker, extent: ViewExtent | undefined, margin: number): Spans | null {
    if (!extent || w.path.length < 2) return null;
    const [x0, y0, x1, y1] = [extent[0] - margin, extent[1] - margin, extent[2] + margin, extent[3] + margin];
    if (!(x1 > x0 && y1 > y0) || x1 - x0 >= WORLD_WIDTH) return null;
    const cx = (x0 + x1) / 2;
    const spans: [number, number][] = [];
    const add = (a: number, b: number) => {
        const last = spans[spans.length - 1];
        if (last && a <= last[1]) last[1] = Math.max(last[1], b);
        else spans.push([a, b]);
    };
    const p = w.path;
    let d = 0;
    for (let i = 0; i < p.length - 1; i++) {
        const [ax, ay] = p[i];
        const [bx, by] = p[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len > 0 && !(Math.max(ay, by) < y0 || Math.min(ay, by) > y1)) {
            // The copy of the view nearest the segment, and its neighbours; the part of the segment
            // inside each (Liang–Barsky), in order along it.
            const k = Math.round(((ax + bx) / 2 - cx) / WORLD_WIDTH);
            const parts: [number, number][] = [];
            for (const j of [k - 1, k, k + 1]) {
                const t = clip(ax, ay, bx, by, x0 + j * WORLD_WIDTH, y0, x1 + j * WORLD_WIDTH, y1);
                if (t) parts.push(t);
            }
            parts.sort((u, v) => u[0] - v[0]);
            for (const [t0, t1] of parts) add(d + t0 * len, d + t1 * len);
        }
        d += len;
    }
    if (spans.length === 1 && spans[0][0] <= 0 && spans[0][1] >= w.length) return null;
    return spans;
}

/** The part of the segment a→b inside the box, as fractions [t0, t1] of its length, or null. */
function clip(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): [number, number] | null {
    let t0 = 0;
    let t1 = 1;
    const dx = bx - ax;
    const dy = by - ay;
    for (const [p, q] of [
        [-dx, ax - x0],
        [dx, x1 - ax],
        [-dy, ay - y0],
        [dy, y1 - ay],
    ]) {
        if (p === 0) {
            if (q < 0) return null;
        } else {
            const r = q / p;
            if (p < 0) t0 = Math.max(t0, r);
            else t1 = Math.min(t1, r);
            if (t0 > t1) return null;
        }
    }
    return [t0, t1];
}

/**
 * Which of `count` slots, each `spacing` long and its mark at `(i + at) × spacing`, have their mark
 * within `pad` meters of a span: index ranges [first, last], inclusive. All of them when `spans` is null.
 */
export function visibleSlots(spans: Spans | null, count: number, spacing: number, at = 0.5, pad = 0): [number, number][] {
    if (count <= 0) return [];
    if (!spans || !(spacing > 0)) return [[0, count - 1]];
    const out: [number, number][] = [];
    for (const [a, b] of spans) {
        const lo = Math.max(0, Math.ceil((a - pad) / spacing - at));
        const hi = Math.min(count - 1, Math.floor((b + pad) / spacing - at));
        if (hi < lo) continue;
        const last = out[out.length - 1];
        if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
        else out.push([lo, hi]);
    }
    return out;
}

/** Whether distance `d` along the path is within `pad` of a span (always, when `spans` is null). */
export function inSpans(spans: Spans | null, d: number, pad = 0): boolean {
    if (!spans) return true;
    for (const [a, b] of spans) if (d >= a - pad && d <= b + pad) return true;
    return false;
}

/** How far beyond the view a painter keeps its marks, in CSS pixels: the largest screen-sized mark reaches about this far from its path. */
export const VIEW_MARGIN_PX = 64;
