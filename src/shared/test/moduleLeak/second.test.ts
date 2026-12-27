import { expect, it } from 'vitest';
import { register } from './register';

// Runs in one worker with its twin (freshModules.test.ts).
it('sees only what this file registered', () => {
  expect(register('second')).toEqual(['second']);
});
