/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // NOTE: Design tokens deliberately live in src/index.css CSS variables
      // (--canvas, --rog-red, etc.) and named component classes (.console-btn-*,
      // .console-card). Do not reintroduce a parallel color/token system here.
      borderRadius: {
        // Preserves the existing pill silhouette (100px) used across badges.
        'full': '100px',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
      animation: {
        // launch-*, slide-in-* and beacon animations are defined (unlayered)
        // in src/index.css which takes precedence — keep them there, single source.
        'fade-in': 'fade-in 0.2s ease-out',
      }
    },
  },
  plugins: [],
}
