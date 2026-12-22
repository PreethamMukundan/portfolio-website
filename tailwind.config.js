/** @type {import('tailwindcss').Config} */
// Theme: "Design doc" (light). Graph paper, ink type, red annotation accent.
// Colors read RGB channel variables from src/index.css, so every utility follows the light/dark theme.
export default {
  content: ['./index.html','./src/**/*.{js,jsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        // Red annotation accent. On paper, 200-400 are tuned as readable text shades
        // (components use them for labels/links), 50-100 are tints, 500 is the base.
        accent: {
          50: 'rgb(var(--c-acc-50) / <alpha-value>)', 100: 'rgb(var(--c-acc-100) / <alpha-value>)', 200: 'rgb(var(--c-acc-200) / <alpha-value>)', 300: 'rgb(var(--c-acc-300) / <alpha-value>)', 400: 'rgb(var(--c-acc-400) / <alpha-value>)',
          500: 'rgb(var(--c-acc-500) / <alpha-value>)', 600: 'rgb(var(--c-acc-600) / <alpha-value>)', 700: 'rgb(var(--c-acc-700) / <alpha-value>)', 800: 'rgb(var(--c-acc-800) / <alpha-value>)', 900: 'rgb(var(--c-acc-900) / <alpha-value>)',
        },
        surface: { DEFAULT: 'rgb(var(--c-paper) / <alpha-value>)', card: 'rgb(var(--c-card) / <alpha-value>)', muted: 'rgb(var(--c-paper-2) / <alpha-value>)', ink: 'rgb(var(--c-ink) / <alpha-value>)' },
        fg: { DEFAULT: 'rgb(var(--c-ink) / <alpha-value>)', soft: 'rgb(var(--c-ink-soft) / <alpha-value>)', muted: 'rgb(var(--c-muted) / <alpha-value>)' },
        line: { DEFAULT: 'rgb(var(--c-line) / <alpha-value>)', strong: 'rgb(var(--c-rule) / <alpha-value>)' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
        heading: ['"Space Grotesk"', 'Inter', 'sans-serif'],
        poppins: ['"Space Grotesk"', 'Inter', 'sans-serif'],
        note: ['Caveat', 'cursive'],
      },
    },
  },
  plugins: [],
}
