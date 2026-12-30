import { defineConfig } from "vitest/config";

/** Tests de la logique du lecteur (src/player), sans navigateur. Les parcours complets sont dans tests/e2e. */
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    // Dates are read and written in local time: the same day everywhere.
    env: { TZ: "Europe/Paris" },
  },
});
