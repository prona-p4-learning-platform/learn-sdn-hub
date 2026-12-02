/** @type {import("jest").Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testRegex: "/test/unit/.*\\.test\\.ts$",
  moduleFileExtensions: ["ts", "js"],
};
