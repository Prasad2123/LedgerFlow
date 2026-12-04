import { Decimal } from 'decimal.js';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export function dec(value: string | number | Decimal | null | undefined): Decimal {
  if (value === null || value === undefined || value === '') {
    return new Decimal(0);
  }
  return new Decimal(value);
}

export function round2(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function round4(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
}

export function num2(value: Decimal.Value): number {
  return Number(round2(value));
}

/**
 * Determine Indian/configured financial year label (e.g., "2026-27") from a YYYY-MM-DD date
 * and the organization's financial year start month (1..12, default 4 for April).
 */
export function getFinancialYear(dateStr: string, startMonth = 4): string {
  const parts = dateStr.split('-').map(Number);
  const year = parts[0] || new Date().getUTCFullYear();
  const month = parts[1] || new Date().getUTCMonth() + 1;

  if (startMonth === 1) {
    return String(year);
  }

  const fyStartYear = month >= startMonth ? year : year - 1;
  const fyEndShort = String((fyStartYear + 1) % 100).padStart(2, '0');
  return `${fyStartYear}-${fyEndShort}`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

