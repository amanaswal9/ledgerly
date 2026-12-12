// End-to-end tests for the interface.
//
// They run the real React app in a browser against a fake backend defined in
// e2e/fake-backend.ts, so they cover the screens and the payloads sent to the
// backend, not the Rust code. The installed Microsoft Edge is used, which
// means no browser has to be downloaded.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // The dev server is shared, and the tests are quick, so one worker is enough.
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:1420",
    channel: "msedge",
    viewport: { width: 1280, height: 900 },
    colorScheme: "light",
  },
  // The tests run against the production build, the same code the app ships,
  // so timings such as the smoothness check mean what they say.
  webServer: {
    command: "npm run build && npx vite preview --port 1420 --strictPort",
    url: "http://localhost:1420",
    reuseExistingServer: true,
  },
});
