import baseConfig from '../../eslint.config.mts';
import { colourTokensOnly } from '../../tools/eslint-colour-tokens.mts';

export default [
  ...baseConfig,
  ...colourTokensOnly,
  {
    // The generated spartan components import each other through their
    // published entry points, as upstream does.
    files: ['**/*.ts'],
    rules: { '@nx/enforce-module-boundaries': 'off' },
  },
];
