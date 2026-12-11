/** @type {import('jest').Config} */
module.exports = {
  rootDir: __dirname,
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/integration/**/*.integration-spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json', isolatedModules: true }],
  },
  moduleNameMapper: {
    '^@guihua/contracts$': '<rootDir>/../../packages/contracts/src/index.ts',
    '^@guihua/database$': '<rootDir>/../../packages/database/src/index.ts',
  },
  testTimeout: 300000,
  maxWorkers: 1,
  forceExit: true,
  verbose: true,
  detectOpenHandles: false,
};
