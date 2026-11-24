import type { Script } from "@ludra/core";

/** The Deal button: three cards from the draw pile into the hand, once the hand is empty. */
export default {
  click({ world }) {
    if (world.deck("hand").size === 0) world.deck("draw").draw("hand", 3);
  },
  update({ self, world }) {
    self.ui!.enabled = world.deck("hand").size === 0 && world.deck("draw").size >= 3;
  },
} satisfies Script;
