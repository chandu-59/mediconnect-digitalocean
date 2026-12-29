// Run the WebView scenarios with mobile Chromium and the mocked native bridge.
const { devices } = require("@playwright/test");
const config = require("./playwright.config");

module.exports = {
  ...config,
  grep: /Android WebView|dashboard tour|baby doctor/,
  projects: [{
    name: "Android Chromium",
    use: { ...devices["Pixel 7"], browserName: "chromium", channel: "chrome" },
  }],
};
