import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['*.ts'],
      exclude: ['*.test.ts', 'types.ts', 'vitest.config.ts'],
      // Negative thresholds cap the number of uncovered branches.
      thresholds: {
        'orders.ts': { branches: -4, lines: 97 },
        'sessions.ts': { branches: -3, lines: 98 },
        'app.ts': { branches: -21, lines: 92 },
        'database.ts': { branches: -2, lines: 100 },
      },
    },
  },
})
