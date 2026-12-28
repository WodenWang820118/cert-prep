/**
 * Stylelint's part of the colour gate (`cert-prep:lint-styles`): the
 * stylesheets take every colour from `src/tokens.css`, the one file that may
 * name one. ESLint checks templates and class lists the same way
 * (`tools/eslint-colour-tokens.mts`).
 */
const message = 'Use a colour token of apps/cert-prep/src/tokens.css.';

export default {
  rules: {
    'color-no-hex': [true, { message }],
    'color-named': ['never', { message }],
    'function-disallowed-list': [
      ['/^rgb/', '/^hsl/', 'hwb', '/^(ok)?lab$/', '/^(ok)?lch$/', 'color'],
      { message },
    ],
  },
  overrides: [
    {
      files: ['apps/cert-prep/src/tokens.css'],
      rules: { 'color-no-hex': null, 'function-disallowed-list': null },
    },
  ],
};
