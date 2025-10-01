module.exports = {
    preset: 'ts-jest',
    testEnvironment: 'node',
    roots: ['<rootDir>/src'],
    testMatch: ['**/tests/**/*.test.ts'],
    collectCoverageFrom: [
        'src/**/*.ts',
        '!src/**/*.d.ts',
        '!src/tests/**/*.ts'
    ],
    // Run tests sequentially to avoid database conflicts
    maxWorkers: 1,
    // Increase timeout for concurrency tests
    testTimeout: 30000,
    // Detect open handles to find leaks
    detectOpenHandles: true,
    // Force exit after tests complete
    forceExit: true
};