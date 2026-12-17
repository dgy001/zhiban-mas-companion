import type { Point, ReferenceRange } from './Evidence';
const normalizedUnit = (unit: string) => unit.replace(/\s/g, '').replace(/[µμ]/g, 'u').toLowerCase();
export const rangeLabel = (range: ReferenceRange) => range.lower === null ? `≤ ${range.upper}` : range.upper === null ? `≥ ${range.lower}` : `${range.lower}–${range.upper}`;

export function chartReferences(points: Point[], unit: string) {
  const last = points.at(-1)!;
  const days = new Map<string, Point[]>();
  for (const point of points) days.set(point.date, [...(days.get(point.date) || []), point]);
  const previousDay = [...days.entries()].filter(([date]) => date < last.date).at(-1)?.[1];
  const previous = previousDay && new Set(previousDay.map(p => p.value)).size === 1 ? previousDay[0] : null;
  const candidate = last.referenceRange;
  const validRange = candidate && normalizedUnit(candidate.unit) === normalizedUnit(unit) &&
    (candidate.lower !== null || candidate.upper !== null) &&
    (candidate.lower === null || Number.isFinite(candidate.lower)) && (candidate.upper === null || Number.isFinite(candidate.upper)) &&
    (candidate.lower === null || candidate.upper === null || candidate.lower <= candidate.upper);
  const range = validRange && days.get(last.date)!.every(p => p.referenceRange && p.referenceRange.lower === candidate.lower && p.referenceRange.upper === candidate.upper && normalizedUnit(p.referenceRange.unit) === normalizedUnit(unit)) ? candidate : null;
  return { range, previous };
}
