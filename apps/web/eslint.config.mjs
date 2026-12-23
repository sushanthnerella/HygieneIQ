import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';

export default [
  ...next, ...ts,
  { rules: {
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    '@next/next/no-img-element': 'off',
  } },
  { ignores: ['.next/**', 'next-env.d.ts'] },
];
