import { describe, expect, it } from 'vitest';
import { calculateGstLine } from '../utils/gst.js';
import { validateAndSanitizeImage } from '../utils/imageValidation.js';
import { getFinancialYear } from '../utils/money.js';

describe('GST & Decimal Financial Calculations', () => {
  it('computes intra-state CGST + SGST exclusive tax cleanly', () => {
    const res = calculateGstLine({
      quantity: 2,
      unitPrice: 100,
      discountPercent: 10,
      taxRate: 18,
      isTaxExempt: false,
      gstApplicable: true,
      taxInclusive: false,
      isInterState: false,
    });

    expect(res.grossAmount).toBe('200.00');
    expect(res.discountAmount).toBe('20.00');
    expect(res.taxableAmount).toBe('180.00');
    expect(res.cgstAmount).toBe('16.20');
    expect(res.sgstAmount).toBe('16.20');
    expect(res.igstAmount).toBe('0.00');
    expect(res.taxAmount).toBe('32.40');
    expect(res.lineTotal).toBe('212.40');
  });

  it('computes inter-state IGST exclusive tax cleanly', () => {
    const res = calculateGstLine({
      quantity: 1,
      unitPrice: 1000,
      discountPercent: 0,
      taxRate: 18,
      isTaxExempt: false,
      gstApplicable: true,
      taxInclusive: false,
      isInterState: true,
    });

    expect(res.taxableAmount).toBe('1000.00');
    expect(res.cgstAmount).toBe('0.00');
    expect(res.sgstAmount).toBe('0.00');
    expect(res.igstAmount).toBe('180.00');
    expect(res.lineTotal).toBe('1180.00');
  });

  it('extracts tax accurately when taxInclusive is true', () => {
    const res = calculateGstLine({
      quantity: 1,
      unitPrice: 118,
      discountPercent: 0,
      taxRate: 18,
      isTaxExempt: false,
      gstApplicable: true,
      taxInclusive: true,
      isInterState: false,
    });

    expect(res.taxableAmount).toBe('100.00');
    expect(res.taxAmount).toBe('18.00');
    expect(res.cgstAmount).toBe('9.00');
    expect(res.sgstAmount).toBe('9.00');
    expect(res.lineTotal).toBe('118.00');
  });

  it('returns zero tax for tax-exempt items or non-GST businesses', () => {
    const res = calculateGstLine({
      quantity: 3,
      unitPrice: 50,
      discountPercent: 0,
      taxRate: 18,
      isTaxExempt: true,
      gstApplicable: true,
      taxInclusive: false,
      isInterState: false,
    });
    expect(res.taxAmount).toBe('0.00');
    expect(res.lineTotal).toBe('150.00');
  });

  it('calculates Indian financial year labels accurately', () => {
    expect(getFinancialYear('2026-04-01', 4)).toBe('2026-27');
    expect(getFinancialYear('2027-03-31', 4)).toBe('2026-27');
    expect(getFinancialYear('2026-01-15', 4)).toBe('2025-26');
  });
});

describe('Image Upload Security Validation', () => {
  it('rejects non-image executable payloads', () => {
    const exeBuffer = Buffer.from('MZ\x90\x00This is an executable');
    expect(() => validateAndSanitizeImage(exeBuffer)).toThrow(/JPEG and PNG/);
  });

  it('strips EXIF APP1 metadata from JPEG buffers and assigns UUID filename', () => {
    // SOI + APP1(length 8, payload "EXIF") + SOS + data + EOI
    const soi = Buffer.from([0xff, 0xd8]);
    const app1 = Buffer.from([0xff, 0xe1, 0x00, 0x06, 0x45, 0x58, 0x49, 0x46]);
    const sosAndImage = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x11, 0x22, 0xff, 0xd9]);
    const raw = Buffer.concat([soi, app1, sosAndImage]);

    const result = validateAndSanitizeImage(raw);
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.filename).toMatch(/^[0-9a-f-]{36}\.jpg$/);
    expect(result.buffer.includes(Buffer.from('EXIF'))).toBe(false);
  });
});
