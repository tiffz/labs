// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { newGame } from '../game/newGame';
import ReviewGoal from './ReviewGoal';

const quiet = () => {};

// A reached goal has paid already. "+39" read as merits still to come.
it('says that a reached goal has paid', () => {
  const game = newGame();
  const goal = { kind: 'pets', from: 0, count: 100, reward: 39, done: true } as const;
  render(<ReviewGoal game={{ ...game, story: { ...game.story, goal } }} onAsk={quiet} onTakeLast={quiet} />);
  expect(screen.queryByText(/\+/)).toBeNull();
  expect(screen.getByText(/Earned 39/)).toBeTruthy();
});
