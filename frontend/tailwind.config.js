/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          600: '#1d4ed8',
          700: '#1e40af',
          800: '#1e3a8a',
        },
        surface: {
          canvas: '#f8fafc',
          panel: '#ffffff',
          subtle: '#f1f5f9',
          border: '#e2e8f0',
        },
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgba(15, 23, 42, 0.04)',
        card: '0 1px 3px 0 rgba(15, 23, 42, 0.05), 0 1px 2px -1px rgba(15, 23, 42, 0.03)',
        panel: '0 10px 30px -12px rgba(15, 23, 42, 0.14)',
      },
    },
  },
  plugins: [],
};
