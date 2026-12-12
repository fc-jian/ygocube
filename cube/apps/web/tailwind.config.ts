import type { Config } from 'tailwindcss';

const config: Config = {
  content: { relative: true, files: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'] },
  theme: {
    extend: {
      colors: {
        felt: { DEFAULT: '#112942', deep: '#09192c', edge: '#1d4269' },
        gold: '#d4af37',
      },
    },
  },
  plugins: [],
};

export default config;
