/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  testEnvironment: "node",
  transform: {
    "^.+\\.(ts|tsx)$": ["babel-jest", { presets: ["babel-preset-expo"] }],
  },
  setupFilesAfterEnv: [],
  collectCoverageFrom: ["src/**/*.{ts,tsx}", "!src/**/node_modules/**"],
};

