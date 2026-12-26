const { defineConfig, devices } = require("@playwright/test");
const fs = require("node:fs");
const baseURL = "http://127.0.0.1:8765";
const python = fs.existsSync("../../backend/venv/Scripts/python.exe")
  ? '"' + require('node:path').resolve('../../backend/venv/Scripts/python.exe') + '"'
  : "python";

module.exports = defineConfig({
  testDir: ".",
  workers: 1,
  timeout: 90000,
  reporter: "list",
  use: { baseURL, timezoneId: "Asia/Kolkata", actionTimeout: 8000 },
  projects: ["iPhone 13", "iPad Mini"].map(name => ({
    name,
    use: { ...devices[name], browserName: "webkit" },
  })),
  webServer: {
    command: python + " server.py",
    url: baseURL + "/health/",
    reuseExistingServer: false,
    timeout: 90000,
  },
});
