/**
 * Tailwind preset for the Helios Hub design system. Every value points at a
 * CSS variable from brand/tokens.css, so Tailwind and plain CSS stay in step.
 * Use inside an element with the `hx` class:
 *   presets: [require('./brand/tailwind-preset').default]
 */
import type { Config } from 'tailwindcss';

import { tokens } from './tokens';

const vars = <G extends keyof typeof tokens>(group: G) =>
  Object.fromEntries(Object.keys(tokens[group]).map((k) => [k, `var(--hx-${String(group)}-${k.replace(/_/g, '-')})`]));

const preset: Partial<Config> = {
  theme: {
    extend: {
      colors: { hx: vars('color'), type: vars('type-hue') },
      fontFamily: { display: ['var(--hx-font-display)'], body: ['var(--hx-font-body)'], mono: ['var(--hx-font-mono)'] },
      fontSize: vars('size'),
      fontWeight: vars('weight'),
      spacing: vars('space'),
      borderRadius: vars('radius'),
      boxShadow: vars('shadow'),
      transitionDuration: { fast: 'var(--hx-motion-fast)', base: 'var(--hx-motion-base)', slide: 'var(--hx-motion-slide)' },
      transitionTimingFunction: { hx: 'var(--hx-motion-ease)' },
      aspectRatio: { reel: '9 / 16', story: '9 / 16', carousel: '4 / 5', image: '4 / 5' },
    },
  },
};

export default preset;
