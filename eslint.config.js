import importPlugin from 'eslint-plugin-import';
import tseslint from 'typescript-eslint';

import { FLOW_SPECIFIC_TEXT, architectureZones } from './architecture.js';

const flowMessage =
  'Rule 5: flow-specific names belong in src/adapters/flow only.';

export default tseslint.config(
  { ignores: ['node_modules', 'dist', 'lint-fixtures'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    plugins: { import: importPlugin },
    settings: {
      'import/resolver': { typescript: { project: './tsconfig.json' } },
      'import/parsers': { '@typescript-eslint/parser': ['.ts'] },
      'import/extensions': ['.ts', '.js'],
    },
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      'import/no-restricted-paths': [
        'error',
        { basePath: import.meta.dirname, zones: architectureZones(import.meta.url) },
      ],
      'import/no-cycle': 'error',
      'import/no-default-export': 'error',
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/adapters/flow/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=/${FLOW_SPECIFIC_TEXT}/]`, message: flowMessage },
        {
          selector: `TemplateElement[value.raw=/${FLOW_SPECIFIC_TEXT}/]`,
          message: flowMessage,
        },
      ],
    },
  },
);
