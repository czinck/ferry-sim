// A scenario bundles the boat, the dock, the starting pose and the conditions.

import {
  nycFerryCatamaran,
  initialState,
  type BoatParams,
  type BoatState,
} from "../sim/boat.ts";
import { makeSlipWorld, type World } from "../sim/world.ts";
import {
  makeEnvironment,
  CALM,
  ROUGH,
  type Environment,
  type EnvConfig,
} from "../sim/environment.ts";

export interface Scenario {
  name: string;
  params: BoatParams;
  state: BoatState;
  world: World;
  env: Environment;
  envConfig: EnvConfig;
  bowThruster: boolean;
}

function build(name: string, cfg: EnvConfig, bowThruster: boolean): Scenario {
  const world = makeSlipWorld();
  // Start out in open water off the slip mouth, with the slip in view up ahead
  // so the destination is clear; you still have to make the approach and turn.
  const state = initialState(-95, 28, 0);
  return {
    name,
    params: nycFerryCatamaran(),
    state,
    world,
    env: makeEnvironment(cfg),
    envConfig: cfg,
    bowThruster,
  };
}

export function calmScenario(): Scenario {
  return build("Calm — slack water", CALM, false);
}

export function roughScenario(): Scenario {
  return build("Rough — East River ebb", ROUGH, false);
}
