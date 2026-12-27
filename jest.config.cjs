module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.{js,mjs,ts,tsx}'],
  moduleFileExtensions: ['js', 'mjs', 'cjs', 'ts', 'tsx', 'json'],
  transform: { '^.+\\.(mjs|js|ts|tsx)$': 'babel-jest' },
  moduleNameMapper: { '\\.css$': '<rootDir>/tests/style.cjs' },
  setupFiles: ['<rootDir>/tests/setup.cjs'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', 'stubs/**/*.js', 'server/**/*.mjs', '!src/types.ts'],
  testTimeout: 60000,
  // Нижняя граница по достигнутому уровню, не цель: цель — 100%.
  coverageThreshold: { global: { statements: 82, branches: 74, functions: 81, lines: 85 } },
  coverageReporters: ['text', 'text-summary'],
}
