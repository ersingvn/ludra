import type { Script } from "@ludra/core";

/** Three cards played to the table wins. */
export default {
  update({ world }) {
    if (world.deck("table").size >= 3) world.win();
  },
} satisfies Script;
