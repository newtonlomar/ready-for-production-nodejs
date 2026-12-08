import base from '../../jest.config.base.js';

/** @type {import('jest').Config} */
export default {
  ...base,
  // The tenant RLS test lives next to its .sql migration, outside src/.
  testMatch: [...base.testMatch, '<rootDir>/migrations/**/*.test.ts'],
};
