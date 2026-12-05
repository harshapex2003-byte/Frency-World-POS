/**
 * Deterministic minor-unit LKR currency helpers.
 * All monetary amounts are stored as integer cents (100 cents = LKR 1.00).
 */

export function toCents(lkrAmount: number | string): number {
  if (typeof lkrAmount === 'number') {
    if (!Number.isFinite(lkrAmount)) return 0;
    return Math.round((lkrAmount + Number.EPSILON) * 100);
  }
  const cleaned = lkrAmount.replace(/[^0-9.-]/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round((parsed + Number.EPSILON) * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function formatLkr(cents: number, includeSymbol = true): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const negative = safeCents < 0;
  const abs = Math.abs(safeCents);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const formattedWhole = whole.toLocaleString('en-US');
  const formattedFrac = frac.toString().padStart(2, '0');
  const sign = negative ? '-' : '';
  return includeSymbol
    ? `${sign}LKR ${formattedWhole}.${formattedFrac}`
    : `${sign}${formattedWhole}.${formattedFrac}`;
}

export function calcPercentOfCents(baseCents: number, percent: number): number {
  if (baseCents <= 0 || percent <= 0) return 0;
  const clampedPercent = Math.min(100, Math.max(0, percent));
  // Multiply using basis points (percent * 100) to avoid floating-point drift
  const basisPoints = Math.round(clampedPercent * 100);
  return Math.round((baseCents * basisPoints) / 10000);
}

export function clampCents(value: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
