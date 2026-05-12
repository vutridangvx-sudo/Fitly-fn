/** File: launch_extension_context.js | Purpose: Centralize Brave/Chromium launch for extension E2E | Layer: Test/E2E | Domain: QA | Deps: @playwright/test */
const { chromium } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXTENSION_PATH = path.resolve(__dirname, '../../..');

const DEFAULT_BRAVE_CANDIDATES = [
  process.env.BRAVE_EXECUTABLE_PATH,
  process.env.FITLY_BROWSER_EXECUTABLE_PATH,
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  path.join(os.homedir(), 'Applications/Brave Browser.app/Contents/MacOS/Brave Browser'),
  '/Users/Shared/Previously Relocated Items 3/Security/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
].filter(Boolean);

function resolveExecutablePath() {
  return DEFAULT_BRAVE_CANDIDATES.find(candidate => fs.existsSync(candidate));
}

async function launchExtensionContext(options = {}) {
  const executablePath = resolveExecutablePath();
  const {
    extraArgs = [],
    headless = false,
    userDataDir = '',
    ...contextOptions
  } = options;

  const launchOptions = {
    headless,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
      ...extraArgs,
    ],
    ...contextOptions,
  };

  if (executablePath) {
    launchOptions.executablePath = executablePath;
  }

  return chromium.launchPersistentContext(userDataDir, launchOptions);
}

module.exports = {
  EXTENSION_PATH,
  launchExtensionContext,
  resolveExecutablePath,
};
