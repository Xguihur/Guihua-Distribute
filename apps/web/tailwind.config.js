/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,ts}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
      },
      colors: {
        ink: '#0b0b0c',
        paper: '#ffffff',
        muted: '#6b6b70',
        line: '#e5e5e7',
        wash: '#f6f6f7',
      },
      maxWidth: {
        content: '1040px',
      },
      spacing: {
        18: '4.5rem',
      },
    },
  },
  plugins: [],
};
