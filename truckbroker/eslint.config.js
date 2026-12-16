import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: { 'no-restricted-syntax': ['error', { selector: "MemberExpression[property.name='innerHTML'][parent.type='AssignmentExpression']", message: 'Use the h() helper; innerHTML is banned to prevent XSS.' }] },
  },
);
