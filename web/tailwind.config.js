/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        mantle: {
          50: '#1a0505',
          100: '#2a0808',
          200: '#3d0d0d',
          300: '#6b1414',
          400: '#991b1b',
          500: '#b91c1c',
          600: '#dc2626',
          700: '#ef4444',
          800: '#f87171',
          900: '#fca5a5',
        },
        shield: {
          bg: '#0a0a0f',
          surface: '#0f0f1a',
          fg: '#e8e8e8',
        },
      },
    },
  },
  plugins: [],
};
