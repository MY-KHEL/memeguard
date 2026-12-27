import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "lib/mint-search.test.ts",
      "lib/risk-labels.test.ts",
      "lib/trading/live-order.test.ts",
      "lib/trading/live-access.test.ts",
      "lib/trading/live-sell.test.ts",
      "lib/trading/live-mark.test.ts",
      "lib/trading/size-note.test.ts",
      "lib/trading/chart-marks.test.ts",
      "lib/trading/live-execute.test.ts",
      "lib/trading/pnl-card.test.ts",
      "lib/trading/realized-pct.test.ts",
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
    },
  },
});
