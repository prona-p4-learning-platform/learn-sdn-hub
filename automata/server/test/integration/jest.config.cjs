const mongoDB = require("@shelf/jest-mongodb/jest-preset");

/** @type {import("jest").Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: "../..",
  testRegex: "/test/integration/.*\\.test\\.ts$",
  moduleFileExtensions: ["ts", "js"],
  ...mongoDB,
};
