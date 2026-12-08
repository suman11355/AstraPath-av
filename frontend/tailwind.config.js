/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: 'rgb(var(--c-void) / <alpha-value>)',
        panel: 'rgb(var(--c-panel) / <alpha-value>)',
        'panel-2': 'rgb(var(--c-panel-2) / <alpha-value>)',
        stroke: 'rgb(var(--c-stroke) / <alpha-value>)',
        neon: 'rgb(var(--c-neon) / <alpha-value>)',
        'neon-2': 'rgb(var(--c-neon-2) / <alpha-value>)',
        'neon-3': 'rgb(var(--c-neon-3) / <alpha-value>)',
        warn: 'rgb(var(--c-warn) / <alpha-value>)',
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        'txt-dim': 'rgb(var(--c-txt-dim) / <alpha-value>)',
        'txt-main': 'rgb(var(--c-txt-main) / <alpha-value>)',
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px 0 rgba(0, 0, 0, 0.06), 0 1px 2px -1px rgba(0, 0, 0, 0.04)',
        'card-md': '0 4px 6px -1px rgba(0, 0, 0, 0.07), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        glow: '0 1px 3px 0 rgba(0, 0, 0, 0.08)',
        'glow-md': '0 2px 4px 0 rgba(0, 0, 0, 0.06)',
        'glow-warn': '0 2px 4px 0 rgba(217, 119, 6, 0.15)',
      },
      animation: {
        'pulse-slow': 'pulse 3s ease-in-out infinite',
        'fade-in': 'fadeIn 0.35s ease-out both',
        'slide-up': 'slideUp 0.4s ease-out both',
        blink: 'blink 1.1s steps(2, start) infinite',
      },
      keyframes: {
        fadeIn: { from: { opacity: '0' }, to: { opacity: '1' } },
        slideUp: { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        blink: { to: { visibility: 'hidden' } },
      },
    },
  },
  plugins: [],
};