import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        'panel-bg': '#1a1a2e',
        'panel-bg-deep': '#0f0f1a',
        'panel-surface': '#16213e',
        'panel-border': '#2a2a4a',
        'panel-text': '#e0e0e0',
        'panel-muted': '#8888aa',
        'panel-accent': '#e94560',
        'panel-accent-hover': '#c73a52',
      },
    },
  },
  plugins: [],
};
export default config;
