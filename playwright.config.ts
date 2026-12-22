import { defineConfig, devices } from '@playwright/test';

// The built app, with the server's answers stood in for unless a test says otherwise.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 4,
  reporter: [['line']],
  use: { baseURL: 'http://localhost:4319/validated/', serviceWorkers: 'block', trace: 'retain-on-failure' },
  webServer: { command: 'npm run -s export:data && cd app && VITE_API_URL= npx vite build --outDir ../.e2e-dist --emptyOutDir && VITE_API_URL= npx vite preview --outDir ../.e2e-dist --port 4319 --strictPort', url: 'http://localhost:4319/validated/', timeout: 120_000, reuseExistingServer: false },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 13'] } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'laptop', use: { ...devices['Desktop Chrome'] } },
  ],
});
