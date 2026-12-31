// What ESLint checks. Run it with "npm run check".
// The recommended rules come from the packages below. Every rule we add, change or switch off has its own line, and says why.
// To switch a rule off everywhere, set it to 'off' under "Our own choices". For one line of code, see CONTRIBUTING.md.
import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import css from '@eslint/css';
import svelte from 'eslint-plugin-svelte';
import ts from 'typescript-eslint';

// The names that are always there in Node, such as "process"
const nodeNames = Object.fromEntries(Object.getOwnPropertyNames(globalThis).map((name) => [name, 'readonly']));
const code = ['**/*.{js,mjs,ts,svelte}'];

export default defineConfig([
  globalIgnores(['dist/', 'data/']),
  // An exception that's no longer needed has to be taken out
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  // The recommended rules
  { files: code, extends: [js.configs.recommended, ts.configs.recommendedTypeChecked] },
  { files: ['**/*.svelte'], extends: [svelte.configs.recommended] },
  { files: ['**/*.css'], plugins: { css }, language: 'css/css', extends: ['css/recommended'] },

  // How to read each kind of file. The first settings that include a file are used, so the second is only for the tests
  { files: code, languageOptions: { parserOptions: { project: ['./tsconfig.app.json', './tsconfig.json'], tsconfigRootDir: import.meta.dirname, extraFileExtensions: ['.svelte'] } } },
  { files: ['**/*.svelte'], languageOptions: { parserOptions: { parser: ts.parser } } },
  // Plain JavaScript has no types, so the rules that need them can't run
  { files: ['**/*.{js,mjs}'], extends: [ts.configs.disableTypeChecked], languageOptions: { globals: nodeNames } },

  // Our own choices
  {
    files: code,
    rules: {
      // Functions with too many paths through them are hard to follow and test. 15 is the most NIST's guide suggests
      complexity: ['error', 15],
      // Only about style, so they don't find mistakes
      '@typescript-eslint/prefer-as-const': 'off',
      '@typescript-eslint/prefer-namespace-keyword': 'off',
      'no-extra-boolean-cast': 'off',
    },
  },
  {
    files: ['**/*.{ts,svelte}'],
    rules: {
      // TypeScript already finds names that don't exist here. It doesn't look at plain JavaScript, so the rule stays on for that
      'no-undef': 'off',
      // Node waits for its own tests and reports the ones that fail, so they don't need "await".
      // Tests inside other tests do need it, but this lets those through too. We don't have any
      '@typescript-eslint/no-floating-promises': ['error', {
        allowForKnownSafeCalls: [{ from: 'package', name: ['describe', 'it', 'suite', 'test'], package: 'node:test' }],
      }],
      // Copying an object without one of its parts means naming that part, as in "const { old: _, ...rest } = all"
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
  {
    files: ['**/*.test.ts'],
    rules: {
      // Pretend parts are marked "async" to act like the real ones, even though they have nothing to wait for
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    files: ['**/*.svelte'],
    rules: {
      // Only for SvelteKit, which this doesn't use
      'svelte/no-export-load-in-svelte-module-in-kit-pages': 'off',
      'svelte/no-navigation-without-resolve': 'off',
      'svelte/valid-prop-names-in-kit-pages': 'off',
      // Only about style
      'svelte/no-useless-mustaches': 'off',
    },
  },
]);
