// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Style only. Kept visible as warnings so real errors can fail the check.
    rules: {
      'react/display-name': 'warn',
      'react/no-unescaped-entities': 'warn',
    },
  },
]);
