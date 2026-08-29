import { describe, expect, it } from 'vitest';
import { requireArgument } from './command.js';
describe('requireArgument', () => {
  it('rejects an omitted option value', () =>
    expect(() => requireArgument('--force', '--project')).toThrow('Missing'));
});
