/**
 * # Marks as styled GeoJSON
 *
 * For a consumer with no renderer of ours: the same marks the renderers draw, as EPSG:4326 GeoJSON
 * with simplestyle-spec properties.
 */

import type {Feature, FeatureCollection, Geometry, Position} from 'geojson';
import {fromMercator, wrapLongitude} from './mercator.js';
import type {Paint} from './paint.js';

/**
 * Marks as EPSG:4326 GeoJSON, styled with simplestyle-spec properties (`stroke`, `stroke-width`,
 * `fill`, …) plus `stroke-dasharray` (pixels), `role`, and for labels `text`, `text-size`,
 * `text-color`, `text-halo` and `text-rotation` (degrees clockwise from the map's east).
 */
export function paintsToGeoJSON(paints: readonly Paint[]): FeatureCollection {
    const features: Feature[] = paints.map((p) => {
        let geometry: Geometry;
        if (p.geometry.type === 'Point') {
            const [lon, lat] = fromMercator(p.geometry.coordinates);
            geometry = {type: 'Point', coordinates: [wrapLongitude(lon), lat]};
        } else if (p.geometry.type === 'LineString') geometry = {type: 'LineString', coordinates: inWorld(p.geometry.coordinates.map(fromMercator))};
        else {
            // Every ring by the outer ring's shift, so holes stay inside it.
            const rings = p.geometry.coordinates.map((r) => r.map(fromMercator) as Position[]);
            const shift = worldShift(rings[0] ?? []);
            geometry = {type: 'Polygon', coordinates: rings.map((r) => r.map(([x, y]) => [x + shift, y]))};
        }
        const properties: Record<string, unknown> = {role: p.role};
        if (p.stroke) {
            properties.stroke = p.stroke.color;
            properties['stroke-width'] = p.stroke.widthPx;
            if (p.stroke.dashPx) properties['stroke-dasharray'] = [...p.stroke.dashPx];
            if (p.stroke.cap) properties['stroke-linecap'] = p.stroke.cap;
            if (p.stroke.join) properties['stroke-linejoin'] = p.stroke.join;
        }
        if (p.fill) {
            properties.fill = p.fill.color;
            properties['fill-opacity'] = p.fill.opacity ?? 1;
        }
        if (p.text) {
            properties.text = p.text.text;
            properties['text-size'] = p.text.sizePx;
            properties['text-color'] = p.text.color;
            properties['text-halo'] = p.text.haloColor;
            properties['text-rotation'] = (-p.text.rotation * 180) / Math.PI;
            if (p.text.boxColor) properties['text-box'] = p.text.boxColor;
            if (p.text.haloPx !== undefined) properties['text-halo-width'] = p.text.haloPx;
            if (p.text.fontFamily) properties['text-font'] = p.text.fontFamily;
            if (p.text.fontWeight !== undefined) properties['text-weight'] = p.text.fontWeight;
            if (p.text.fontStyle) properties['text-style'] = p.text.fontStyle;
            if (p.text.outline) properties['text-outline'] = {...p.text.outline};
        }
        return {type: 'Feature', geometry, properties};
    });
    return {type: 'FeatureCollection', features};
}

/**
 * The whole-world shift (a multiple of 360) that puts a shape's first point in [-180, 180). A shape
 * across ±180° keeps its points continuous (179, 181), so it is moved as one, never folded point by
 * point, which would draw its segment across the line the long way round the world.
 */
function worldShift(coords: readonly Position[]): number {
    const first = coords[0]?.[0];
    return first === undefined ? 0 : wrapLongitude(first) - first;
}

function inWorld(coords: Position[]): Position[] {
    const shift = worldShift(coords);
    return shift === 0 ? coords : coords.map(([x, y]) => [x + shift, y]);
}
