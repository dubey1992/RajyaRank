import type { Config } from 'tailwindcss';

/**
 * Shared Tailwind preset. Both apps extend this so colors, radii, and the
 * Devanagari-aware font stack read as one system.
 */
const preset: Partial<Config> = {
  theme: {
    extend: {
      colors: {
        navy: {
          100: '#eaf3f8',
          800: '#12476f',
          900: '#0b2f4f',
          950: '#071f35',
        },
        orange: {
          100: '#ffedd5',
          500: '#f97316',
          600: '#ea580c',
        },
        teal: {
          100: '#ddf7f1',
          500: '#0ea58a',
          600: '#0f8b78',
        },
        ink: '#102235',
        muted: '#607286',
        line: '#dfe8ee',
        'surface-soft': '#f6f9fb',
        success: '#15803d',
        danger: '#be123c',
        warning: '#b45309',
        // The public website (home, AI tutor, demo). Text on saffron is ink:
        // white on it is too faint to read.
        site: {
          ink: '#0B1736',
          deep: '#050B1E',
          raised: '#1B2C66',
          line: '#22336B',
          edge: '#8090BF',
          soft: '#C8D1EA',
          saffron: '#FF8A2A',
          'saffron-soft': '#FFB877',
          'saffron-deep': '#A84A06',
          cream: '#FFF1E3',
          sky: '#EAF0FF',
          'sky-ink': '#2B4BB8',
          mint: '#DDF5EA',
          'mint-soft': '#7FE0B0',
          'mint-ink': '#106B44',
          lilac: '#F1E9FF',
          mist: '#F6F7FB',
          body: '#4A5470',
          rule: '#E6E9F1',
          field: '#7C86A0',
          error: '#A3341F',
        },
      },
      boxShadow: {
        card: '0 24px 60px rgba(11, 23, 54, 0.16)',
        float: '0 14px 30px rgba(0, 0, 0, 0.3)',
        lift: '0 30px 70px rgba(0, 0, 0, 0.4)',
      },
      borderRadius: {
        sm: '10px',
        md: '14px',
        lg: '22px',
        card: '24px',
        panel: '28px',
      },
      fontFamily: {
        // var(...) falls back to the literal family name in apps that don't
        // define --font-sans/--font-noto-deva (i.e. haven't wired next/font
        // via their own layout) — same as the old unloaded-webfont behavior.
        sans: ['var(--font-sans, Poppins)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--rr-font-display)'],
        body: ['var(--rr-font-body)'],
        deva: ['var(--font-noto-deva, "Noto Sans Devanagari")', 'var(--font-sans, Poppins)', 'ui-sans-serif', 'sans-serif'],
      },
    },
  },
};

export default preset;
