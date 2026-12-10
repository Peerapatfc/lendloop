import { ConvexError } from "convex/values";

/** Strict YYYY-MM-DD check that also rejects impossible dates (2026-02-31). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function todayUtc(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Throws unless both dates are valid, start <= end, and start is not in the past. */
export function assertValidRange(startDate: string, endDate: string): void {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    throw new ConvexError("INVALID_DATE");
  }
  if (startDate > endDate) throw new ConvexError("INVALID_RANGE");
  if (startDate < todayUtc()) throw new ConvexError("START_IN_PAST");
}

/** Inclusive ranges overlap. ISO strings compare correctly as plain strings. */
export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}
