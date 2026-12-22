import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['shared/test/**/*.test.ts', 'tests/**/*.test.ts', 'worker/test/**/*.test.ts'] } });
