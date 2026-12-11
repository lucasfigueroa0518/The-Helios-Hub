/**
 * The materials (build-2-contract.md §3, generator.md G22, G31): the type, backgrounds and type scales
 * our house looks really use, by id, so the architect can mix them per working factor and the
 * composer can build what the charter names. "Our colors" stay the Helios palette; a material is a
 * font, a ground or a type scale taken from whichever look holds the closest one.
 *
 * Only materials a look or a kit already uses, each traced to its source in a comment. The CSS for
 * each lives here too (materialsCss), restated from its source because the frame kit renders in a
 * clean headless browser; frame-kit.ts puts it in the shell.
 *
 * materialsCard() is the architect's card (id · look · kind · what, no CSS); materialsReference()
 * goes into the composer's KIT_REFERENCE (how each is applied).
 */
export const MATERIAL_KINDS = ['font', 'background', 'type-scale'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export interface Material {
  /** Stable kebab-case id the charter's carry lines name. */
  id: string;
  /** The house look it comes from (a LOOKS id). */
  look: string;
  kind: MaterialKind;
  /** One plain line: what it is. */
  what: string;
  /** How the composer applies it: the class, CSS variable or helper. */
  use: string;
}

export const MATERIALS: readonly Material[] = [
  // Source: app/fonts/PragmaticaExtended-Bold.(woff2|otf); --font-heading in
  // explainers/design/helios-design-system/colors_and_type.css.
  {
    id: 'font-pragmatica',
    look: 'helios-design-system',
    kind: 'font',
    what: 'Pragmatica Extended Bold: the wide, heavy Helios heading face, set uppercase.',
    use: 'font-family: var(--font-heading), weight 700 only; the .headline class sets it uppercase with tight leading.',
  },
  // Source: explainers/design/fonts/Roboto-{300,400,500,700}.woff2; --font-body in colors_and_type.css.
  {
    id: 'font-roboto',
    look: 'helios-design-system',
    kind: 'font',
    what: 'Roboto, weights 300 to 700: the plain Helios body face.',
    use: 'font-family: var(--font-body), weight 300, 400, 500 or 700.',
  },
  // Source: explainers/real-case/kit/components/style.js (FONT_FILES.gochi, --hand), the AI Drama
  // case-board kit; file explainers/real-case/design/fonts/GochiHand-Regular.ttf.
  {
    id: 'font-gochi-hand',
    look: 'ai-drama',
    kind: 'font',
    what: 'Gochi Hand: a hand-lettered marker face, as notes on the case board.',
    use: 'font-family: var(--font-hand), or the .hand class; one weight (400).',
  },
  // Source: the Daily Carousels white canvas (app/social/render/preview/preview.css, .dc[data-canvas="white"]
  // in frame-kit.ts): #FFFFFF with no texture.
  {
    id: 'bg-white',
    look: 'daily-carousels',
    kind: 'background',
    what: 'Plain white, no grid or texture; near-black type.',
    use: 'class .bg-white on the frame\'s outermost box (with .fill).',
  },
  // Source: lib/stories/render/stories.css .st-bd-white .st-bg (the Explainers' 72px drafting grid at 10% ink,
  // with a faint orange glow top right).
  {
    id: 'bg-grid-paper',
    look: 'morning-download',
    kind: 'background',
    what: 'White with a faint drafting grid and a soft orange glow top right; near-black type.',
    use: 'class .bg-grid-paper on the frame\'s outermost box (with .fill).',
  },
  // Source: lib/stories/render/stories.css .st-bd-orange .st-bg (the orange flood, warm at the top, red at the bottom).
  {
    id: 'bg-orange-flood',
    look: 'morning-download',
    kind: 'background',
    what: 'An orange flood, lit warm at the top and deepening red at the bottom; off-black type, white accents.',
    use: 'class .bg-orange-flood on the frame\'s outermost box (with .fill).',
  },
  // Source: lib/stories/render/stories.css .st-bd-green .st-bg (the green flood with soft light top right).
  {
    id: 'bg-green-flood',
    look: 'morning-download',
    kind: 'background',
    what: 'A green flood with soft white light top right; white type.',
    use: 'class .bg-green-flood on the frame\'s outermost box (with .fill).',
  },
  // Source: app/social/render/preview/preview.css .lfd-logo-plate (#F4F2ED, the warm paper Last Few Days sets logos on).
  {
    id: 'bg-warm-paper',
    look: 'last-few-days',
    kind: 'background',
    what: 'Warm off-white paper, flat; near-black type.',
    use: 'class .bg-warm-paper on the frame\'s outermost box (with .fill), or on a card.',
  },
  // Source: explainers/design/helios-design-system/premium.css (.premium) and the stage tokens in colors_and_type.css.
  {
    id: 'bg-helios-stage',
    look: 'helios-design-system',
    kind: 'background',
    what: 'The lit charcoal stage: warm glow top right, faint white light top left, a low red bloom; white type.',
    use: 'class .premium on the frame\'s outermost box (with .fill); data-premium="full" turns the light up for a cover; .stage is the same charcoal without the light.',
  },
  // Source: app/social/render/preview/preview.css .lfd-hook, .lfd-kicker, .lfd-headline, .lfd-body (the Last Few
  // Days cover and story type). The kicker is raised from 22px to the 26px floor (MIN_TEXT_PX).
  {
    id: 'type-lfd-cover',
    look: 'last-few-days',
    kind: 'type-scale',
    what: 'Last Few Days cover words over a picture: a 72px uppercase Pragmatica hook whose last line is lit orange, a small tracked kicker, a 42px headline and a 31px body.',
    use: 'classes .lfd-hook (wrap its lit last line in <span class="lfd-lit">), .lfd-kicker, .lfd-headline, .lfd-body; over a picture, add a .scrim under them.',
  },
];

/** The CSS for each material, keyed by id (the font faces themselves are in the frame kit's shell). */
const CSS: Record<string, string> = {
  'font-pragmatica': '',
  'font-roboto': '',
  'font-gochi-hand': `.hand { font-family: var(--font-hand); font-weight: 400; }`,
  'bg-white': `.bg-white { background: #FFFFFF; color: #0A0A0A; }`,
  'bg-grid-paper': `.bg-grid-paper {
  background:
    linear-gradient(rgba(23, 23, 23, 0.10) 1.5px, transparent 1.5px) 0 -0.75px / 72px 72px,
    linear-gradient(90deg, rgba(23, 23, 23, 0.10) 1.5px, transparent 1.5px) -0.75px 0 / 72px 72px,
    radial-gradient(900px 760px at 96% 0%, rgba(255, 94, 26, 0.07), transparent 62%),
    #FFFFFF;
  color: #171717;
}`,
  'bg-orange-flood': `.bg-orange-flood {
  background:
    radial-gradient(90% 38% at 50% 0%, rgba(255, 178, 120, 0.62) 0%, rgba(255, 178, 120, 0) 100%),
    radial-gradient(80% 34% at 50% 100%, rgba(222, 50, 60, 0.42) 0%, rgba(222, 50, 60, 0) 100%),
    #FF5E1A;
  color: #171717;
}`,
  'bg-green-flood': `.bg-green-flood {
  background:
    radial-gradient(1000px 820px at 92% 0%, rgba(255, 255, 255, 0.14), transparent 60%),
    linear-gradient(168deg, #1B9C17 0%, #138510 46%, #0E690C 100%);
  color: #FFFFFF;
}`,
  'bg-warm-paper': `.bg-warm-paper { background: #F4F2ED; color: #0A0A0A; }`,
  'bg-helios-stage': '',
  'type-lfd-cover': `.lfd-hook { font-family: var(--font-heading); font-weight: 700; font-size: 72px; line-height: 70px; letter-spacing: -0.03em; text-transform: uppercase; }
.lfd-hook .lfd-lit { color: #FF6A2A; text-shadow: 0 0 36px rgba(255, 94, 26, 0.28); }
.lfd-kicker { font-family: var(--font-body); font-weight: 700; font-size: 26px; line-height: 30px; letter-spacing: 0.28em; text-transform: uppercase; color: rgba(255, 255, 255, 0.66); }
.lfd-headline { font-family: var(--font-heading); font-weight: 700; font-size: 42px; line-height: 50px; letter-spacing: -0.02em; }
.lfd-body { font-family: var(--font-body); font-weight: 400; font-size: 31px; line-height: 42px; color: rgba(255, 255, 255, 0.66); }`,
};

/** Every material's CSS, for the frame kit's shell. */
export function materialsCss(): string {
  return MATERIALS.map((m) => CSS[m.id] ?? '')
    .filter(Boolean)
    .join('\n');
}

/** The architect's card: what each material is, by id, with no CSS. */
export function materialsCard(materials: readonly Material[] = MATERIALS): string {
  return [
    '# The materials card',
    'Type, backgrounds and type scales our looks use, by id. A post may take each from a different look; our colors stay the Helios palette.',
    ...materials.map((m) => `- ${m.id} · ${m.look} · ${m.kind} · ${m.what}`),
  ].join('\n');
}

/** The composer's reference: how each material is applied (goes into KIT_REFERENCE). */
export function materialsReference(materials: readonly Material[] = MATERIALS): string {
  return [
    '## Materials (the charter names them by id; use only the ones it names)',
    ...materials.map((m) => `- ${m.id} (${m.kind}, from ${m.look}): ${m.what} Use: ${m.use}`),
  ].join('\n');
}
