/**
 * Array helpers for lists of any length. `target.push(...items)` and `Math.min(...items)` pass each
 * item as an argument, and past about 100,000 of them the call overflows the stack: a large area's
 * decoration at street zoom, or a ring of a few hundred thousand points, has that many.
 */

/** Appends every item of `items` to `target`, and returns `target`. */
export function pushAll<T>(target: T[], items: readonly T[]): T[] {
    for (let i = 0; i < items.length; i++) target.push(items[i]);
    return target;
}

/** The smallest and largest of `values`: `[Infinity, -Infinity]` for none. */
export function minMax(values: readonly number[]): [number, number] {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
    return [lo, hi];
}
