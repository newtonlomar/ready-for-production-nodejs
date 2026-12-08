import base from '../../jest.config.base.js';

/**
 * Integration suites each create a throwaway database but share ONE cluster-wide `park_api` login role, and each
 * run re-sets its password. Two suites in parallel would invalidate each other's password, so run test files
 * one at a time.
 * @type {import('jest').Config}
 */
export default { ...base, maxWorkers: 1 };
