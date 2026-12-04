interface LedgerFlowLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  invertText?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-8 h-8 rounded-md',
  md: 'w-9 h-9 rounded-lg',
  lg: 'w-11 h-11 rounded-xl',
};

export function LedgerFlowLogo({
  size = 'md',
  showText = false,
  subtitle,
  invertText = false,
  className = '',
}: LedgerFlowLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      <img
        src="/logo.svg"
        alt="LedgerFlow logo"
        className={`${SIZE_CLASSES[size]} shrink-0 object-contain dark:ring-1 dark:ring-white/15`}
      />
      {showText && (
        <span className="min-w-0">
          <span
            className={`block font-semibold tracking-tight leading-tight truncate ${
              size === 'lg' ? 'text-lg' : 'text-base'
            } ${invertText ? 'text-[#FFFFFF]' : 'text-ink'}`}
          >
            LedgerFlow
          </span>
          {subtitle && (
            <span
              className={`block text-[11px] leading-tight truncate ${
                invertText ? 'text-[#A8B5C0]' : 'text-ink-secondary'
              }`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
