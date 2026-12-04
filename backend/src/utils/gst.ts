import { Decimal } from 'decimal.js';
import { dec, round2 } from './money.js';

export interface GstLineInput {
  quantity: string | number;
  unitPrice: string | number;
  discountPercent?: string | number;
  taxRate: string | number;
  isTaxExempt: boolean;
  gstApplicable: boolean;
  taxInclusive: boolean;
  isInterState: boolean;
}

export interface GstLineResult {
  grossAmount: string;
  discountAmount: string;
  taxableAmount: string;
  cgstRate: string;
  cgstAmount: string;
  sgstRate: string;
  sgstAmount: string;
  igstRate: string;
  igstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

/**
 * Computes line-item discount, taxable value, CGST/SGST or IGST split, and line total
 * using exact decimal arithmetic (ROUND_HALF_UP).
 */
export function calculateGstLine(input: GstLineInput): GstLineResult {
  const qty = dec(input.quantity);
  const price = dec(input.unitPrice);
  const discPct = dec(input.discountPercent ?? 0);
  const effectiveTaxRate =
    !input.gstApplicable || input.isTaxExempt ? new Decimal(0) : dec(input.taxRate);

  const gross = qty.mul(price);
  const discount = gross.mul(discPct).div(100);
  const netAfterDiscount = gross.minus(discount);

  let taxable: Decimal;
  let taxTotal: Decimal;

  if (effectiveTaxRate.isZero()) {
    taxable = netAfterDiscount;
    taxTotal = new Decimal(0);
  } else if (input.taxInclusive) {
    // Price already includes tax: taxable = net / (1 + rate/100)
    const divisor = new Decimal(1).plus(effectiveTaxRate.div(100));
    taxable = netAfterDiscount.div(divisor);
    taxTotal = netAfterDiscount.minus(taxable);
  } else {
    taxable = netAfterDiscount;
    taxTotal = taxable.mul(effectiveTaxRate).div(100);
  }

  const roundedTaxable = new Decimal(round2(taxable));
  const roundedTax = new Decimal(round2(taxTotal));

  let cgstRate = new Decimal(0);
  let sgstRate = new Decimal(0);
  let igstRate = new Decimal(0);
  let cgstAmount = new Decimal(0);
  let sgstAmount = new Decimal(0);
  let igstAmount = new Decimal(0);

  if (effectiveTaxRate.gt(0)) {
    if (input.isInterState) {
      igstRate = effectiveTaxRate;
      igstAmount = roundedTax;
    } else {
      cgstRate = effectiveTaxRate.div(2);
      sgstRate = effectiveTaxRate.div(2);
      // Split tax evenly, assigning any 0.01 rounding remainder consistently
      cgstAmount = new Decimal(round2(roundedTax.div(2)));
      sgstAmount = roundedTax.minus(cgstAmount);
    }
  }

  const lineTotal = roundedTaxable.plus(roundedTax);

  return {
    grossAmount: round2(gross),
    discountAmount: round2(discount),
    taxableAmount: round2(roundedTaxable),
    cgstRate: cgstRate.toFixed(4),
    cgstAmount: round2(cgstAmount),
    sgstRate: sgstRate.toFixed(4),
    sgstAmount: round2(sgstAmount),
    igstRate: igstRate.toFixed(4),
    igstAmount: round2(igstAmount),
    taxAmount: round2(roundedTax),
    lineTotal: round2(lineTotal),
  };
}

