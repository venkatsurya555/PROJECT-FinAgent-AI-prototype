/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: {
          DEFAULT: '#F3EEE8',
          soft: '#F8F5F1',
          card: '#FFFEFC',
          border: '#E1D9CF',
        },
        tealbrand: {
          DEFAULT: '#17645F',
          dark: '#104945',
          darker: '#0B3532',
          light: '#23807A',
          soft: '#E4F0EE',
        },
        coral: {
          DEFAULT: '#FF6845',
          hover: '#E85534',
          soft: '#FFEBE5',
        },
        navy: {
          900: '#0B3532',
          800: '#104945',
          700: '#17645F',
        },
        brand: {
          blue: '#17645F',
          indigo: '#1F7A74',
          violet: '#FF6845',
          sky: '#2A9D8F',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
}
