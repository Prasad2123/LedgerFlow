import { formatCurrency } from './format';

export type ShareDocumentType =
  | 'INVOICE'
  | 'QUOTATION'
  | 'SALES_ORDER'
  | 'CREDIT_NOTE'
  | 'SALES_RETURN'
  | 'PAYMENT_RECEIPT';

export type DesktopWhatsAppTarget = 'web' | 'app';

export const DEFAULT_DOC_LABELS: Record<ShareDocumentType, string> = {
  INVOICE: 'Invoice',
  QUOTATION: 'Quotation',
  SALES_ORDER: 'Sales Order',
  CREDIT_NOTE: 'Credit Note',
  SALES_RETURN: 'Sales Return',
  PAYMENT_RECEIPT: 'Payment Receipt',
};

/**
 * Strips spaces, hyphens, parentheses, and leading 0 / +91.
 * Prepends '91' for 10-digit Indian mobile numbers.
 */
export function normalizeWhatsAppPhone(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  let cleaned = rawPhone.replace(/[\s\-().]/g, '').trim();
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith('0091')) {
    cleaned = cleaned.slice(4);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function isValidWhatsAppPhone(rawPhone?: string | null): boolean {
  const normalized = normalizeWhatsAppPhone(rawPhone);
  return normalized.length >= 10 && normalized.length <= 15;
}

export function isMobileDevice(userAgent?: string): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /Android|iPhone|iPad|iPod/i.test(ua);
}

export function buildWhatsAppDocumentMessage(params: {
  customerName?: string | null;
  documentLabel: string;
  documentNumber: string;
  businessName: string;
  totalAmount: number | string;
  balanceDue?: number | string | null;
  currency?: string;
  shareUrl: string;
}): string {
  const customer = params.customerName?.trim() || 'Customer';
  const currency = params.currency || 'INR';
  const totalFormatted = formatCurrency(params.totalAmount, currency);
  const balNum = Number(params.balanceDue ?? 0);

  const lines: string[] = [
    `Hello ${customer},`,
    '',
    `Here is your ${params.documentLabel} (${params.documentNumber}) from *${params.businessName}*.`,
    '',
    `Amount: ${totalFormatted}`,
  ];

  if (!Number.isNaN(balNum) && balNum > 0) {
    lines.push(`Balance Due: ${formatCurrency(balNum, currency)}`);
  }

  lines.push('', 'View / Download PDF:', params.shareUrl, '', 'Thank you for your business.');
  return lines.join('\n');
}

export function buildWhatsAppMobileUrl(phone: string, message: string): string {
  const normalized = normalizeWhatsAppPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppWebUrl(phone: string, message: string): string {
  const normalized = normalizeWhatsAppPhone(phone);
  return `https://web.whatsapp.com/send?phone=${normalized}&text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppDesktopAppUrl(phone: string, message: string): string {
  const normalized = normalizeWhatsAppPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppShareUrl(
  phone: string,
  message: string,
  desktopTarget: DesktopWhatsAppTarget = 'web',
  userAgent?: string,
): string {
  if (isMobileDevice(userAgent)) {
    return buildWhatsAppMobileUrl(phone, message);
  }
  return desktopTarget === 'app'
    ? buildWhatsAppDesktopAppUrl(phone, message)
    : buildWhatsAppWebUrl(phone, message);
}
