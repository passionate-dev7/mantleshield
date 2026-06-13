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
          50: '#f8f7ff',
          100: '#f0edff',
          200: '#e3dcff',
          300: '#cdbaff',
          400: '#b295ff',
          500: '#9463ff',
          600: '#7d3bff',
          700: '#6e1aff',
          800: '#5100d9',
          900: '#3d00a3',
        },
      },
    },
  },
  plugins: [],
};
