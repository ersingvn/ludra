import type { Script } from "@ludra/core";

/** Far above the world: a shooter's "range" keeps it silent there (nothing to shoot is that close). */
const PARKED = -5000;

/**
 * A boss cannon: an entity with only a shooter (with a "range"), waiting far off screen. While the
 * Warden is in params.phase (boss.ts sets it), the cannon rides on the boss and fires its pattern;
 * the rest of the time it parks again. Swapping which cannon rides is how the boss changes pattern.
 */
export default {
  update({ self, world, params }) {
    const boss = world.all("health").find((e) => e.id.includes("warden") && e.exists);
    const active = !!boss && boss.state.phase === params.phase && boss.y > 100;
    self.state.active = active;
    if (!active || !boss) {
      self.y = PARKED;
      return;
    }
    self.x = boss.x;
    self.y = boss.y + 12;
  },
} satisfies Script;
