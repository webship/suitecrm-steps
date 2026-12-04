#!/usr/bin/env node
'use strict';

// After a run: does each default user's case list show what it showed before the run? SuiteCRM keeps the list's last
// filter for the user, on the site; a scenario's search left there would show the next person a filtered (or empty)
// list, as if the site were broken. The pack clears it after a scenario that searched; this checks it did.
//
// For each user of the users registry it logs in, in a fresh browser, opens the case list without touching its Filter,
// and reads the subjects it shows: they must be the sample cases of the user's security groups (site/accounts.json,
// site/sample.json; an administrator sees them all). The site of cucumber.js must be up; run it before the tidy.
//
// Usage: node tests/check-lists-left.js

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const config = require(path.join(root, 'cucumber.js')).default;
const { launchUrl, users } = config.worldParameters;
const accounts = JSON.parse(fs.readFileSync(path.join(root, 'site', 'accounts.json'), 'utf8')).users;
const cases = JSON.parse(fs.readFileSync(path.join(root, 'site', 'sample.json'), 'utf8')).cases;

/** The sample cases a user's list shows unfiltered: those of its groups, every one for an administrator. */
function expected(username) {
  const a = accounts.find((x) => x.userName === username);
  if (!a) return null;
  return cases.filter((c) => a.type === 'admin' || c.groups.some((g) => a.groups.includes(g))).map((c) => c.name).sort();
}

(async () => {
  const browser = await chromium.launch();
  const problems = [];
  try {
    for (const handle of Object.keys(users)) {
      const user = users[handle];
      const want = expected(user.username);
      if (!want) continue;
      // One more try when the site is slow to answer (a first list load right after a run): never on a wrong list.
      for (let attempt = 1; attempt <= 2; attempt += 1) {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      try {
        await page.goto(`${launchUrl}/#/Login`);
        await page.fill('input[name="username"]', user.username);
        await page.fill('input[name="password"]', user.password);
        await page.click('#login-button');
        await page.waitForURL(/#\/home/, { timeout: 60000 });
        await page.goto(`${launchUrl}/#/cases`);
        const listed = page.waitForResponse((r) => /\/api\/graphql/.test(r.url()) && /recordList/.test(r.request().postData() || ''), { timeout: 60000 }).catch(() => null);
        await page.locator('table').first().waitFor({ state: 'visible', timeout: 60000 });
        await listed;
        await page.waitForTimeout(1500);
        const shown = (await page.locator('table tbody tr td.column-name').allInnerTexts()).map((t) => t.trim()).filter(Boolean).sort();
        const same = shown.length === want.length && shown.every((s, i) => s === want[i]);
        if (!same) problems.push(`${handle}: the case list shows ${shown.length ? shown.map((s) => `"${s}"`).join(', ') : 'nothing'}; unfiltered it shows ${want.map((s) => `"${s}"`).join(', ')} (a filter left on the site?)`);
        else console.log(`${handle}: the case list shows its ${want.length} sample case(s), unfiltered.`);
        break;
      } catch (err) {
        if (attempt === 2) problems.push(`${handle}: ${String(err.message || err).split('\n')[0]}`);
      } finally {
        await context.close();
      }
      }
    }
  } finally {
    await browser.close();
  }
  if (problems.length) {
    console.error(`The run left a case list as it did not find it:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
})();
