import { defineConfig } from "vite";
import { resolve } from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@flock/shared": resolve(__dirname, "../shared/src/index.ts"),
    },
  },
  server: {
    port: 3000,
  },
});
