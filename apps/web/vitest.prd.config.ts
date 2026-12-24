import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

/**
 * Acceptance cases written from PRD_v2.0.md, not from the code. Each title starts with the PRD requirement it checks.
 * Kept out of `vitest run` because the cases for open defects fail on purpose. Run with: bash scripts/prd-check.sh
 */
const config = mergeConfig(base, defineConfig({}));
config.test!.include = ['tests/prd/**/*.prd.ts'];
export default config;
