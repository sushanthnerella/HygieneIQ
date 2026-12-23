import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';

export default [
  ...next, ...ts,
  { rules: {
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    '@next/next/no-img-element': 'off',
    // Full reloads on login, logout and outlet switch are deliberate: they drop the previous person's data.
    '@next/next/no-location-assign-relative-destination': 'off',
  } },
  { ignores: ['.next/**', 'next-env.d.ts'] },
];
