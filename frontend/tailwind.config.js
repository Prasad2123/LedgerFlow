/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: 'var(--color-brand)',
          hover: 'var(--color-brand-hover)',
          light: 'var(--color-brand-light)',
          on: 'var(--color-on-brand)',
        },
        surface: {
          DEFAULT: 'var(--color-surface)',
          bg: 'var(--color-bg)',
          subtle: 'var(--color-surface-subtle)',
          elevated: 'var(--color-surface-elevated)',
        },
        ink: {
          DEFAULT: 'var(--color-text)',
          secondary: 'var(--color-text-secondary)',
          muted: 'var(--color-text-muted)',
        },
        line: {
          DEFAULT: 'var(--color-border)',
          strong: 'var(--color-border-strong)',
        },
        status: {
          successText: 'var(--color-success-text)',
          successBg: 'var(--color-success-bg)',
          successBorder: 'var(--color-success-border)',
          warningText: 'var(--color-warning-text)',
          warningBg: 'var(--color-warning-bg)',
          warningBorder: 'var(--color-warning-border)',
          errorText: 'var(--color-error-text)',
          errorBg: 'var(--color-error-bg)',
          errorBorder: 'var(--color-error-border)',
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        modal: 'var(--shadow-modal)',
      },
    },
  },
  plugins: [],
};
