import { LABS_E2E_HOOKS_COMPILED_IN } from '../../../shared/test/labsE2eHooks';
import React from 'react';
import { World, SystemRunner, GameLoop } from '../engine';
import { MovementSystem, ShadowSystem, CatInputBridgeSystem, CatStateSystem, JumpImpulseSystem, RunControlSystem, CatChoiceSystem, sitForTest } from '../engine';
import { WorldContext } from './WorldContextCore';

function createGame(): { world: World; loop: GameLoop } {
  const world = new World();
  const systems = new SystemRunner();
  systems.add(CatChoiceSystem);
  systems.add(RunControlSystem);
  systems.add(JumpImpulseSystem);
  systems.add(MovementSystem);
  systems.add(ShadowSystem);
  systems.add(CatInputBridgeSystem);
  systems.add(CatStateSystem);
  const loop = new GameLoop(world, systems);
  (window as unknown as { __ECS_DEBUG__?: unknown }).__ECS_DEBUG__ = {
    get world() { return world; },
  } as unknown;
  return { world, loop };
}

const WorldProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [{ world, loop }] = React.useState(createGame);

  React.useEffect(() => {
    // For browser tests, which cannot wait for the cat to choose.
    if (!LABS_E2E_HOOKS_COMPILED_IN) return;
    (window as unknown as { __CATS__?: unknown }).__CATS__ = { world, sit: (name: string) => sitForTest(world, name) };
  }, [world]);

  React.useEffect(() => {
    loop.start();
    return () => loop.stop();
  }, [loop]);

  return (
    <WorldContext.Provider value={world}>
      {children}
    </WorldContext.Provider>
  );
};

export default WorldProvider;
