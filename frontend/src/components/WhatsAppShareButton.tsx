import { Check, Copy, ExternalLink, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../providers/AuthProvider';
import { useToast } from '../providers/ToastProvider';
import { apiClient, ApiClientError } from '../services/apiClient';
import {
  buildWhatsAppDesktopAppUrl,
  buildWhatsAppDocumentMessage,
  buildWhatsAppShareUrl,
  buildWhatsAppWebUrl,
  DEFAULT_DOC_LABELS,
  isMobileDevice,
  isValidWhatsAppPhone,
  type DesktopWhatsAppTarget,
  type ShareDocumentType,
} from '../utils/whatsapp';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Modal } from './ui/Modal';

const DESKTOP_MODE_STORAGE_KEY = 'ledgerflow_whatsapp_desktop_mode';

function getStoredDesktopMode(): DesktopWhatsAppTarget {
  try {
    const val = localStorage.getItem(DESKTOP_MODE_STORAGE_KEY);
    return val === 'app' ? 'app' : 'web';
  } catch {
    return 'web';
  }
}

export interface WhatsAppShareButtonProps {
  documentType: ShareDocumentType;
  documentId: string;
  documentNumber: string;
  documentLabel?: string;
  customerName?: string | null;
  customerPhone?: string | null;
  totalAmount: number | string;
  balanceDue?: number | string | null;
  businessName?: string | null;
  currency?: string;
  size?: 'sm' | 'md';
  variant?: 'primary' | 'secondary' | 'ghost';
  compact?: boolean;
  getPdfFile?: () => Promise<File | null>;
}

export function WhatsAppShareButton({
  documentType,
  documentId,
  documentNumber,
  documentLabel,
  customerName,
  customerPhone,
  totalAmount,
  balanceDue,
  businessName,
  currency,
  size = 'sm',
  variant = 'secondary',
  compact = false,
  getPdfFile,
}: WhatsAppShareButtonProps) {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(false);
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [manualPhone, setManualPhone] = useState(customerPhone ?? '');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [desktopTarget, setDesktopTarget] = useState<DesktopWhatsAppTarget>(getStoredDesktopMode);
  const [readyShare, setReadyShare] = useState<{
    shareUrl: string;
    message: string;
    phone: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const resolvedBusinessName = businessName || activeOrg?.organizationName || 'LedgerFlow Business';
  const resolvedCurrency = currency || activeOrg?.currency || 'INR';
  const resolvedLabel = documentLabel || DEFAULT_DOC_LABELS[documentType];

  const generateAndLaunch = async (targetPhone: string, modeOverride?: DesktopWhatsAppTarget) => {
    const mode = modeOverride ?? desktopTarget;
    setLoading(true);
    try {
      const res = await apiClient.post<{ token: string; shareUrl: string; expiresAt: string }>(
        '/documents/share-link',
        { documentType, documentId },
      );

      const message = buildWhatsAppDocumentMessage({
        customerName,
        documentLabel: resolvedLabel,
        documentNumber,
        businessName: resolvedBusinessName,
        totalAmount,
        balanceDue,
        currency: resolvedCurrency,
        shareUrl: res.shareUrl,
      });

      if (
        getPdfFile &&
        isMobileDevice() &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function'
      ) {
        try {
          const pdfFile = await getPdfFile();
          if (pdfFile && navigator.canShare?.({ files: [pdfFile] })) {
            await navigator.share({
              title: `${resolvedLabel} ${documentNumber}`,
              text: message,
              files: [pdfFile],
            });
            setPhoneModalOpen(false);
            return;
          }
        } catch {
          // Fall back smoothly to direct wa.me deep link if user cancels or OS denies file share
        }
      }

      const waUrl = buildWhatsAppShareUrl(targetPhone, message, mode);
      const popup = window.open(waUrl, '_blank', 'noopener,noreferrer');

      setPhoneModalOpen(false);
      if (!popup) {
        setReadyShare({ shareUrl: res.shareUrl, message, phone: targetPhone });
        showToast('info', 'Popup blocked', 'Use the direct WhatsApp launch links in the modal.');
      } else {
        showToast('success', 'WhatsApp share opened');
      }
    } catch (err) {
      showToast(
        'error',
        'Unable to create share link',
        err instanceof ApiClientError ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  };

  const handleTriggerClick = async () => {
    if (!isValidWhatsAppPhone(customerPhone)) {
      setManualPhone(customerPhone ?? '');
      setPhoneError(null);
      setPhoneModalOpen(true);
      return;
    }
    await generateAndLaunch(customerPhone!);
  };

  const handleModeChange = (nextMode: DesktopWhatsAppTarget) => {
    setDesktopTarget(nextMode);
    try {
      localStorage.setItem(DESKTOP_MODE_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleCopyLink = async () => {
    if (!readyShare) return;
    try {
      await navigator.clipboard.writeText(readyShare.shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('error', 'Unable to copy link');
    }
  };

  const mobile = isMobileDevice();

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        isLoading={loading}
        onClick={handleTriggerClick}
        title={`Share ${resolvedLabel} ${documentNumber} on WhatsApp`}
        aria-label={`Share ${resolvedLabel} ${documentNumber} on WhatsApp`}
      >
        <MessageCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        {!compact && <span>WhatsApp</span>}
      </Button>

      {/* Missing Phone Fallback Modal (and optional Desktop Target selector) */}
      <Modal
        open={phoneModalOpen}
        onClose={() => setPhoneModalOpen(false)}
        title={`Share ${resolvedLabel} on WhatsApp`}
        maxWidth="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!isValidWhatsAppPhone(manualPhone)) {
              setPhoneError('Enter a valid 10-digit WhatsApp mobile number');
              return;
            }
            setPhoneError(null);
            generateAndLaunch(manualPhone);
          }}
        >
          <p className="text-xs text-ink-secondary leading-relaxed">
            No valid phone number is saved for{' '}
            <strong className="text-ink">{customerName || 'this customer'}</strong>. Enter their
            10-digit WhatsApp number to send <strong className="text-ink">{documentNumber}</strong>.
          </p>

          <Input
            label="Customer WhatsApp Number"
            type="tel"
            required
            placeholder="9876543210"
            value={manualPhone}
            onChange={(e) => {
              setManualPhone(e.target.value);
              if (phoneError) setPhoneError(null);
            }}
            error={phoneError ?? undefined}
          />

          {!mobile && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-ink">Desktop Launch Method</p>
              <div className="grid grid-cols-2 border border-line divide-x divide-line rounded-md overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleModeChange('web')}
                  className={`px-3 py-2 text-xs font-medium transition-colors ${
                    desktopTarget === 'web'
                      ? 'bg-brand text-brand-on'
                      : 'bg-surface text-ink-secondary hover:bg-surface-subtle'
                  }`}
                >
                  WhatsApp Web (Instant)
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('app')}
                  className={`px-3 py-2 text-xs font-medium transition-colors ${
                    desktopTarget === 'app'
                      ? 'bg-brand text-brand-on'
                      : 'bg-surface text-ink-secondary hover:bg-surface-subtle'
                  }`}
                >
                  WhatsApp Desktop App
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button type="button" variant="secondary" onClick={() => setPhoneModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={loading}>
              <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
              Send via WhatsApp
            </Button>
          </div>
        </form>
      </Modal>

      {/* Fallback Launcher Modal when browser blocks popup */}
      <Modal
        open={Boolean(readyShare)}
        onClose={() => setReadyShare(null)}
        title={`WhatsApp Share Ready: ${documentNumber}`}
        maxWidth="max-w-md"
      >
        {readyShare && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary leading-relaxed">
              Your browser blocked opening a new tab automatically. Launch WhatsApp directly or
              copy the read-only PDF link below.
            </p>

            <div className="p-3 rounded-md border border-line bg-surface-bg flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-ink truncate">{readyShare.shareUrl}</span>
              <Button type="button" size="sm" variant="secondary" onClick={handleCopyLink}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={buildWhatsAppWebUrl(readyShare.phone, readyShare.message)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md bg-brand text-brand-on text-xs font-medium hover:bg-brand-hover"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open WhatsApp Web
              </a>
              <a
                href={buildWhatsAppDesktopAppUrl(readyShare.phone, readyShare.message)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-line-strong bg-surface text-xs font-medium text-ink hover:bg-surface-subtle"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                WhatsApp App
              </a>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
