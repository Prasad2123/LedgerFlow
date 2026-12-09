export function formatCurrency(amount: string | number | null | undefined, currency = 'INR'): string {
  const num = Number(amount ?? 0);
  if (Number.isNaN(num)) return '₹0.00';
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toFixed(2)}`;
  }
}

export function hasSellingPrice(price: string | number | null | undefined): boolean {
  if (price === null || price === undefined) return false;
  const trimmed = String(price).trim();
  if (!trimmed) return false;
  return !Number.isNaN(Number(trimmed));
}

export function formatSellingPrice(
  price: string | number | null | undefined,
  currency = 'INR',
  fallback = 'Set at billing',
): string {
  if (!hasSellingPrice(price)) return fallback;
  return formatCurrency(price, currency);
}

export function formatNumber(val: string | number | null | undefined, decimals = 2): string {
  const num = Number(val ?? 0);
  if (Number.isNaN(num)) return '0';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
