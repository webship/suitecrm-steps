#!/usr/bin/env node
'use strict';

// Leaves a saved Cases list filter on the site, on purpose, for CI's check of the tidy: logs in as a user of the users
// registry (developer by default) in a fresh browser, searches the case list for "Export" and waits for SuiteCRM's own
// save of that filter. The tidy that follows must reset it and keep every other preference of the user.
//
// Usage: node tests/leave-filter.js [handle]   (the site of cucumber.js must be up)

const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const { launchUrl, users } = require(path.join(root, 'cucumber.js')).default.worldParameters;
const handle = process.argv[2] || 'developer';
const user = users[handle];
if (!user) { console.error(`No user "${handle}" in the users registry.`); process.exit(1); }

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    await page.goto(`${launchUrl}/#/Login`);
    await page.fill('input[name="username"]', user.username);
    await page.fill('input[name="password"]', user.password);
    await page.click('#login-button');
    await page.waitForURL(/#\/home/, { timeout: 60000 });
    await page.goto(`${launchUrl}/#/cases`);
    await page.locator('table').first().waitFor({ state: 'visible', timeout: 60000 });
    await page.locator('button').filter({ hasText: /^\s*Filter\s*$/ }).first().click();
    await page.locator('scrm-field.field-name-name input').first().fill('Export');
    const saved = page.waitForResponse((r) => /\/api\/graphql/.test(r.url()) && (r.request().postData() || '').includes('save-ui-user-preferences')
      && (r.request().postData() || '').includes('"values":["Export"]'), { timeout: 60000 });
    await page.locator('button').filter({ hasText: /^\s*Search\s*$/ }).first().click();
    await saved;
    console.log(`Left a saved Cases list filter ("Export") for ${handle}.`);
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(`Could not leave the filter: ${String(err.message || err).split('\n')[0]}`); process.exit(1); });
