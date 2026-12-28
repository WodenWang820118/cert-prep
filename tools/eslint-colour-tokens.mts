/**
 * ESLint's part of the colour gate: no literal colour and no class of
 * Tailwind's own palette in templates, inline styles and class lists. Stylelint
 * checks the stylesheets (`stylelint.config.mjs`), and `src/tokens.css` is the
 * one place that may name a colour. The palette is also dropped from the theme,
 * so such a class would draw nothing.
 */
const LITERAL_COLOUR = String.raw`(?:^|[\s:'"(\[,_])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(`;
const PALETTE_CLASS = String.raw`(?:^|[\s:'"])(?:bg|text|border(?:-[xytrblse])?|outline|ring|fill|stroke|from|via|to|accent|caret|decoration|divide|shadow|placeholder)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b`;
const FORBIDDEN = `/${LITERAL_COLOUR}|${PALETTE_CLASS}/i`;

const message =
  'Use a colour token of apps/cert-prep/src/tokens.css instead of a literal colour or a palette class.';

export const colourTokensOnly = [
  {
    files: ['**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=${FORBIDDEN}]`, message },
        { selector: `TemplateElement[value.raw=${FORBIDDEN}]`, message },
      ],
    },
  },
  {
    files: ['**/*.html'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `TextAttribute[value=${FORBIDDEN}]`, message },
        { selector: `LiteralPrimitive[value=${FORBIDDEN}]`, message },
      ],
    },
  },
];
