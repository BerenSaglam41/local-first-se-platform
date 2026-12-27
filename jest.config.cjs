// tests/vfs_slicer.test.ts is the one suite that loads the real tree-sitter native C++ addon
// (every other suite either avoids it entirely or mocks it — see the rationale already
// documented in tests/bootstrap.test.ts and tests/knowledge.test.ts). Running --runInBand puts
// every test file in one shared process; tree-sitter's native binding does not tolerate the
// cumulative native allocations from 260+ unrelated tests sharing that process, and intermittently
// (empirically ~20-40% of full-suite runs) starts returning empty/corrupted parse trees. It is
// excluded from this config and run as its own isolated process — see jest.vfs.config.cjs and the
// combined `test`/`test:coverage` npm scripts.
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // plugins/claude-cli's real entry point (dynamically imported by DynamicPluginLoader — the
  // same code path both production and tests exercise) needs explicit .ts extensions on its
  // relative imports for real Node ESM/native-TS execution to resolve them at all. ts-jest's
  // default compile of that same file otherwise rejects them (TS5097: "can only end with a '.ts'
  // extension when allowImportingTsExtensions is enabled"). `noEmit: true` here is required
  // alongside it (TypeScript enforces the pairing) and is safe: it only affects ts-jest's own
  // in-memory compile for tests, never the project's real `tsc -p .` build (a separate invocation
  // against the unmodified root tsconfig.json, which still emits dist/ normally).
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: {
        allowImportingTsExtensions: true,
        noEmit: true,
      },
    }],
  },
  testMatch: ['**/tests/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/tests/vfs_slicer\\.test\\.ts$'],
  modulePathIgnorePatterns: ['<rootDir>/.se_workspaces/'],
  verbose: true,
  forceExit: true,
  clearMocks: true,
  resetMocks: true,
  restoreMocks: true,
  // Jest's own 5000ms default was never realistic for this suite: most tests boot a real Kernel,
  // which spawns real `git` subprocesses per task (init, worktree add/prune, commit, merge) even
  // with a fake LLM CLI plugin, and the app's own ReasoningCoordinator/MissionExecutionPolicy
  // already document that a real provider call can legitimately take ~125s (see ADR-0012) against
  // a 240000ms internal timeout. Tests were intermittently timing out under system load — not
  // from a code bug, but from a test-harness default that was already too tight before any of
  // that real subprocess work, confirmed by running the same failing tests in isolation (they
  // passed every time). 30s gives real work room to finish while still failing fast on an actual
  // hang.
  testTimeout: 30000,
  moduleNameMapper: {
    '^uuid$': require.resolve('uuid'),
    '^(\\.\\.?/.*)\\.js$': '$1',
  },
};
