const cor = (nome) => `rgb(var(--${nome}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        border: { DEFAULT: cor('border'), forte: cor('border-forte') },
        background: cor('background'),
        foreground: cor('foreground'),
        subtle: cor('subtle'),
        ink: { DEFAULT: cor('ink'), fg: cor('ink-fg') },
        marca: cor('marca'),
        sys: { DEFAULT: cor('sys'), fg: cor('sys-fg') },
        // botão principal e seleção: tinta escura, como no Napalma
        primary: { DEFAULT: cor('ink'), foreground: cor('ink-fg') },
        secondary: { DEFAULT: cor('card'), foreground: cor('foreground') },
        destructive: { DEFAULT: cor('neg'), foreground: cor('card') },
        muted: { DEFAULT: cor('muted'), foreground: cor('muted-foreground') },
        accent: { DEFAULT: cor('accent'), foreground: cor('foreground') },
        card: { DEFAULT: cor('card'), foreground: cor('foreground') },
        pos: { DEFAULT: cor('pos'), soft: cor('pos-soft') },
        neg: { DEFAULT: cor('neg'), soft: cor('neg-soft') },
        warn: { DEFAULT: cor('warn'), soft: cor('warn-soft') },
        info: { DEFAULT: cor('info'), soft: cor('info-soft') },
      },
      boxShadow: {
        card: '0 1px 2px rgb(16 16 16 / 0.04)',
        overlay: '0 12px 32px -8px rgb(16 16 16 / 0.22), 0 2px 6px rgb(16 16 16 / 0.06)',
      },
    },
  },
  plugins: [],
};
