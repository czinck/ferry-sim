// A scenario bundles the boat, the Hudson map, the starting pose and conditions.

import {
  nycFerryCatamaran,
  initialState,
  type BoatParams,
  type BoatState,
} from "../sim/boat.ts";
import { makeHudsonWorld, type World } from "../sim/world.ts";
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
  const world = makeHudsonWorld();
  // Spawn in the river just off Hoboken, pointed out toward the route.
  const state = initialState(-840, -330, 0.6);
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
  return build("Hudson · Calm", CALM, false);
}

export function roughScenario(): Scenario {
  return build("Hudson · Rough ebb", ROUGH, false);
}
