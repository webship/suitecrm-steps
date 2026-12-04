'use strict';

// Case step definitions: the test content a scenario makes and removes (a case made by the managing user through the
// site's REST API, removed after the scenario), a new case through the site's form, one case and what a person does on
// it (an update on its thread, its status, its assignee), what it shows, and what a user may not see or do.
//
// The site is one page: a change saves without a page load, and the steps wait for the record and its thread to show
// it. Name test content "Webship test …": the Workspace's `cmd-tools-suitecrm-cli.sh <site> --tidy` removes what a
// stopped run left.

const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, exactly, tidy, open, alerts, actOrExplain, waitForValue, api, disposeApi, caseNamed, accountId, remember,
  removeCases, personNamed, consoleMark, allowConsole,
} = require('./suitecrm-helpers');
const { stepMark, allowResizeError, allowNotificationsError } = require('./suitecrm-console');

/** SuiteCRM's statuses of a case, by the name its list shows: their value and the state they belong to. */
const STATUSES = {
  'New': ['Open_New', 'Open'], 'Assigned': ['Open_Assigned', 'Open'], 'Pending Input': ['Open_Pending Input', 'Open'],
  'Closed': ['Closed_Closed', 'Closed'], 'Rejected': ['Closed_Rejected', 'Closed'], 'Duplicate': ['Closed_Duplicate', 'Closed'],
};

/** The case on screen, or a friendly error. */
function current(world) {
  const c = world.suitecrm && world.suitecrm.case;
  if (!c) throw friendly({ message: 'No case is open.', hint: 'Open one first with When I open the case "…".' });
  return c;
}

/** A field of the record on screen. */
function field(world, name) {
  return world.page.locator(`scrm-field.field-name-${name}`).first();
}

/** The value a field of the record on screen shows. */
async function shown(world, name) {
  return tidy(await field(world, name).innerText().catch(() => ''));
}

/** Wait until the record on screen shows its fields, or say what the page shows. */
async function waitForRecord(world) {
  const ok = await world.page.locator('scrm-field.field-name-case_number').first().waitFor({ state: 'visible', timeout: budget(world) * 2 }).then(() => true).catch(() => false);
  if (!ok) {
    const said = (await alerts(world.page)).join(' ');
    throw new Error(`the page shows no case${said ? ` (the site says "${said}")` : ''}`);
  }
}

/** Open a case's page and wait for its record. */
async function showCase(world, c) {
  world.suitecrm = Object.assign(world.suitecrm || {}, { case: c });
  await open(world, `#/cases/record/${c.id}`);
}

/** The updates of the case on screen: each entry's text ("<user name> [Internal Update] <text> <date>"). */
async function updates(world) {
  return (await world.page.locator('.case-updates .case-updates-item').allInnerTexts().catch(() => [])).map(tidy);
}

/** The Edit button of the record on screen. */
function editButton(world) {
  return world.page.locator('scrm-record-header button, .record-header button, button').filter({ hasText: /^\s*Edit\s*$/ }).first();
}

/** Edit the record on screen (its Edit button), do what the step does, and save it; wait until it shows again. */
async function editAndSave(world, fn) {
  const page = world.page;
  const edit = editButton(world);
  const offered = await edit.waitFor({ state: 'visible', timeout: budget(world) }).then(() => true).catch(() => false);
  if (!offered) throw new Error('the case offers no Edit (the user may not change it)');
  await edit.click();
  const save = page.locator('button').filter({ hasText: /^\s*Save\s*$/ }).first();
  await save.waitFor({ state: 'visible', timeout: budget(world) });
  await fn();
  await save.click();
  const back = await waitForValue(() => edit.isVisible(), (v) => v, budget(world) * 2);
  if (!back.ok) throw new Error(`the case was not saved${(await alerts(page)).length ? `: ${(await alerts(page)).join(' ')}` : ''}`);
}

/** Pick a user in the Assigned to box of the record in edit (its list, filtered by the name typed). */
async function pickUser(world, who) {
  const page = world.page;
  await field(world, 'assigned_user_name').locator('[role="combobox"]').first().click();
  const filter = page.locator('.p-dropdown-panel input').first();
  await filter.waitFor({ state: 'visible', timeout: budget(world) });
  await filter.fill('');
  await filter.type(who.split(' ')[0], { delay: 40 });
  const item = page.locator('.p-dropdown-panel li').filter({ hasText: exactly(who) }).first();
  const offered = await item.waitFor({ state: 'visible', timeout: budget(world) }).then(() => true).catch(() => false);
  if (!offered) {
    const names = (await page.locator('.p-dropdown-panel li').allInnerTexts().catch(() => [])).map(tidy).filter(Boolean);
    throw new Error(`the box offers no "${who}"${names.length ? ` (it offers ${names.join(', ')})` : ''}`);
  }
  await item.click();
}

// ---------------------------------------------------------------------------
// Test content
// ---------------------------------------------------------------------------

/**
 * Make a case as the managing user through the site's REST API: status New, nobody assigned, for the account of
 * cucumber.js. The site puts it in the security groups of its maker and of its account. A case of the name a stopped
 * run left goes first. It goes after the scenario.
 *
 * Example #1: Given there is a case "Webship test update"
 * Example #2: Given there is a case "Webship test status"
 * Example #3: And there is a case "Webship test work"
 * Example #4: Given there is a case "Webship test list"
 * Example #5: Given there is a case "Webship test viewer"
 *
 */
Given(/^there is a case "([^"]*)"$/, async function (name) {
  await removeCases(this, name);
  remember(this, name);
  const account = await accountId(this, (this.parameters && this.parameters.account) || 'Webship Customer');
  const made = await api(this, 'POST', 'module', { data: { type: 'Cases', attributes: {
    name, status: 'Open_New', state: 'Open', account_id: account, assigned_user_id: '', description: 'Made by a test scenario; it goes after the scenario.',
  } } });
  this.suitecrm = Object.assign(this.suitecrm || {}, { case: { id: made.data.id, name } });
});

/**
 * Make sure there is no case of the name: one there is removed, as the managing user.
 *
 * Example #1: Given there is no case "Webship test new"
 * Example #2: Given there is no case "Webship test made"
 * Example #3: And there is no case "Webship test new"
 * Example #4: Then there is no case "Webship test new"
 * Example #5: Given there is no case "Webship test made"
 *
 */
Given(/^there is no case "([^"]*)"$/, async function (name) {
  await removeCases(this, name);
});

// ---------------------------------------------------------------------------
// A new case
// ---------------------------------------------------------------------------

/**
 * Create a case as the session's user through the site's form (Cases, Create): its subject, the account of cucumber.js
 * (the site asks every case for one) and, when the step gives one, its description. It goes after the scenario.
 *
 * Example #1: When I create a case "Webship test made"
 * Example #2: When I create a case "Webship test made" with the description "The page title shows the old name."
 * Example #3: And we create a case "Webship test made"
 * Example #4: When I create a case "Webship test made" with the description "Seen on the test site."
 * Example #5: When create a case "Webship test made"
 *
 */
When(/^(I |we )*create a case "([^"]*)"(?: with the description "([^"]*)")?$/, async function (pronounCase, name, description) {
  remember(this, name);
  const page = this.page;
  const account = (this.parameters && this.parameters.account) || 'Webship Customer';
  const mark = stepMark(this);
  await actOrExplain('create the case', name, async () => {
    await open(this, '#/cases/edit');
    await field(this, 'name').locator('input').waitFor({ state: 'visible', timeout: budget(this) * 2 });
    await field(this, 'name').locator('input').fill(name);
    await field(this, 'account_name').locator('[role="combobox"]').first().click();
    const filter = page.locator('.p-dropdown-panel input').first();
    await filter.waitFor({ state: 'visible', timeout: budget(this) });
    await filter.type(account.split(' ')[0], { delay: 40 });
    const item = page.locator('.p-dropdown-panel li').filter({ hasText: exactly(account) }).first();
    await item.waitFor({ state: 'visible', timeout: budget(this) });
    await item.click();
    if (description) await field(this, 'description').locator('textarea').fill(description);
    await page.locator('button').filter({ hasText: /^\s*Save\s*$/ }).first().click();
    const saved = await waitForValue(() => page.url(), (u) => /#\/cases\/record\/[0-9a-f-]{36}/.test(u), budget(this) * 2);
    if (!saved.ok) throw new Error(`the site did not open the new case${(await alerts(page)).length ? `: ${(await alerts(page)).join(' ')}` : ''}`);
  }, 'Cases, Create: the form has Subject, Account Name (required) and Description, and Save opens the new case.');
  const id = page.url().match(/#\/cases\/record\/([0-9a-f-]{36})/)[1];
  this.suitecrm = Object.assign(this.suitecrm || {}, { case: { id, name } });
  await waitForRecord(this);
  // The new case is there: the site's late resize handler on this route change (the form to the record), if it threw
  // (webship-js#700).
  allowResizeError(this, mark);
});

// ---------------------------------------------------------------------------
// One case
// ---------------------------------------------------------------------------

/**
 * Open a case by its subject (found by the managing user).
 *
 * Example #1: When I open the case "Webship test update"
 * Example #2: When I open the case "The login page does not keep the user name"
 * Example #3: And we open the case "Exported reports have no date"
 * Example #4: Given I open the case "Webship test status"
 * Example #5: When open the case "The upload error page has no way back"
 *
 */
When(/^(I |we )*open the case "([^"]*)"$/, async function (pronounCase, name) {
  const c = await caseNamed(this, name);
  const mark = stepMark(this);
  await showCase(this, c);
  await actOrExplain('open the case', name, () => waitForRecord(this), 'To assert a refusal, use Then I should be refused the case "…".');
  // The record is there: the site's late resize handler on this route change, if it threw (webship-js#700).
  allowResizeError(this, mark);
});

/**
 * Post an update on the thread of the case on screen (its "Updates" box and Submit).
 *
 * Example #1: When I post the update "Checked on the test site" on the case
 * Example #2: When I post the update "It happens in every browser" on the case
 * Example #3: And we post the update "Fixed in the export" on the case
 * Example #4: When I post the update "Waiting for the customer" on the case
 * Example #5: When post the update "Checked on the test site" on the case
 *
 */
When(/^(I |we )*post the update "([^"]*)" on the case$/, async function (pronounCase, text) {
  current(this);
  await actOrExplain('post the update', text, async () => {
    const box = this.page.locator('.case-updates textarea').first();
    await box.waitFor({ state: 'visible', timeout: budget(this) });
    await box.fill(text);
    await this.page.locator('.case-updates button.create-thread-item-button').first().click();
    const posted = await waitForValue(() => updates(this), (list) => list.some((e) => e.includes(text)), budget(this));
    if (!posted.ok) throw new Error('the update did not show on the thread');
  }, 'The case\'s Updates box and its Submit button.');
});

/**
 * Set the status of the case on screen (its Edit, the State and the Status, Save): New, Assigned, Pending Input (open),
 * Closed, Rejected, Duplicate (closed).
 *
 * Example #1: When I set the status of the case to "Pending Input"
 * Example #2: When I set the status of the case to "Closed"
 * Example #3: And we set the status of the case to "Assigned"
 * Example #4: When I set the status of the case to "Rejected"
 * Example #5: When set the status of the case to "Pending Input"
 *
 */
When(/^(I |we )*set the status of the case to "([^"]*)"$/, async function (pronounCase, status) {
  current(this);
  const pair = STATUSES[status];
  if (!pair) throw friendly({ message: `"${status}" is not a status of a case.`, hint: `The statuses: ${Object.keys(STATUSES).join(', ')}.` });
  await actOrExplain('set the status of the case to', status, () => editAndSave(this, async () => {
    await field(this, 'state').locator('select').selectOption(pair[1]);
    await waitForValue(() => field(this, 'status').locator('select option').allInnerTexts(), (o) => o.map(tidy).includes(status), budget(this));
    await field(this, 'status').locator('select').selectOption(pair[0]);
  }), 'The case\'s Edit: its State (Open or Closed) and the Status it offers, then Save.');
});

/**
 * Assign the case on screen to a user by the name the site shows (its Edit, the Assigned to box, Save), or to nobody
 * ("nobody").
 *
 * Example #1: When I assign the case to "Owner Test"
 * Example #2: When I assign the case to "Developer Test"
 * Example #3: And we assign the case to "nobody"
 * Example #4: When I assign the case to "Owner Test"
 * Example #5: When assign the case to "Developer Test"
 *
 */
When(/^(I |we )*assign the case to "([^"]*)"$/, async function (pronounCase, who) {
  current(this);
  await actOrExplain('assign the case to', who, () => editAndSave(this, async () => {
    if (/^nobody$/i.test(who)) {
      const clear = field(this, 'assigned_user_name').locator('.p-dropdown-clear-icon').first();
      await clear.waitFor({ state: 'visible', timeout: budget(this) });
      await clear.click();
      return;
    }
    await pickUser(this, who);
  }), 'The case\'s Edit, then Assigned to: type a name and pick it, then Save.');
});

/**
 * Assert the status of the case on screen.
 *
 * Example #1: Then the status of the case should be "New"
 * Example #2: Then the status of the case should be "Pending Input"
 * Example #3: And the status of the case should be "Assigned"
 * Example #4: Then the status of the case should be "Closed"
 * Example #5: Then the status of the case should be "Pending Input"
 *
 */
Then(/^the status of the case should be "([^"]*)"$/, async function (status) {
  current(this);
  const result = await waitForValue(() => shown(this, 'status'), (v) => exactly(status).test(v), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the case to be "${status}", but it is "${result.value || 'not shown'}".`, hint: 'The case\'s Status field shows its status.' });
});

/**
 * Assert who the case on screen is assigned to (the name the site shows), or that nobody is.
 *
 * Example #1: Then the case should be assigned to "Owner Test"
 * Example #2: Then the case should be assigned to "Developer Test"
 * Example #3: And the case should not be assigned
 * Example #4: Then the case should be assigned to "Sales Test"
 * Example #5: Then the case should not be assigned
 *
 */
Then(/^the case should (?:be assigned to "([^"]*)"|not be assigned)$/, async function (who) {
  current(this);
  const test = (v) => (who ? exactly(who).test(v) : v === '');
  const result = await waitForValue(() => shown(this, 'assigned_user_name'), test, budget(this));
  if (!result.ok) {
    throw friendly({ message: who ? `Expected the case to be assigned to ${who}, but it is "${result.value || 'nobody'}".` : `Expected nobody to be assigned the case, but it is ${result.value}.`, hint: 'The case\'s Assigned to field shows its assignee (empty for nobody).' });
  }
});

/**
 * Assert the thread of the case on screen shows an update that holds the text, by a user (a handle of the registry,
 * its full name or its user name: the thread shows the user name).
 *
 * Example #1: Then the case should show the update "Checked on the test site" by "Developer Test"
 * Example #2: Then the case should show the update "The session cookie is set too late." by "Owner Test"
 * Example #3: And the case should show the update "Reproduced on the test site." by "developer"
 * Example #4: Then the case should show the update "Seen it, nothing to change" by "Viewer Test"
 * Example #5: Then the case should show the update "Fixed in the upload settings." by "Developer Test"
 *
 */
Then(/^the case should show the update "([^"]*)" by "([^"]*)"$/, async function (text, who) {
  current(this);
  const person = personNamed(this, who);
  const test = (e) => e.toLowerCase().startsWith(person.username.toLowerCase() + ' ') && e.includes(text);
  let result = await waitForValue(() => updates(this), (list) => list.some(test), Math.min(5000, budget(this)));
  if (!result.ok) {
    // The thread fills in after the record: open the case again, as a person reloads it, and wait.
    await showCase(this, current(this));
    result = await waitForValue(() => updates(this), (list) => list.some(test), budget(this));
  }
  if (!result.ok) {
    throw friendly({ message: `Expected the case's thread to show the update "${text}" by ${who}, but it shows ${(result.value || []).slice(0, 6).map((e) => `"${e.slice(0, 60)}"`).join(', ') || 'nothing'}.`, hint: 'The thread shows each update with its author\'s user name ("developer"), an internal one marked "Internal Update".' });
  }
});

/**
 * Assert the session may not change the case on screen: the case offers no Edit. Its Updates box may still be there
 * (a user whose role only reads cases may still post an update).
 *
 * Example #1: Then I should not be able to change the case
 * Example #2: Then we should not be able to change the case
 * Example #3: And I should not be able to change the case
 * Example #4: But I should not be able to change the case
 * Example #5: Then should not be able to change the case
 *
 */
Then(/^(I |we )*should not be able to change the case$/, async function (pronounCase) {
  current(this);
  await waitForRecord(this);
  await this.page.locator('.case-updates').first().waitFor({ state: 'visible', timeout: budget(this) }).catch(() => {});
  const edit = await editButton(this).isVisible().catch(() => false);
  if (edit) throw friendly({ message: 'Expected the case to offer no change, but it offers its Edit.', hint: 'A user whose role reads cases without editing them sees no Edit.' });
});

/**
 * Open a case by its subject (found by the managing user) and assert that the site refuses it to the session: its
 * message "You are not authorized to view this page. Please contact your system administrator.", and no record of it.
 *
 * Example #1: Then I should be refused the case "The release checklist of the site"
 * Example #2: Then we should be refused the case "Exported reports have no date"
 * Example #3: And I should be refused the case "The release checklist of the site"
 * Example #4: But I should be refused the case "Exported reports have no date"
 * Example #5: Then should be refused the case "The release checklist of the site"
 *
 */
Then(/^(I |we )*should be refused the case "([^"]*)"$/, async function (pronounCase, name) {
  const c = await caseNamed(this, name);
  const mark = consoleMark(this);
  const resizeMark = stepMark(this);
  await showCase(this, c);
  const result = await waitForValue(() => alerts(this.page), (list) => list.some((a) => /You are not authorized to view this page/i.test(a)), budget(this));
  const shownCase = tidy(await this.page.locator('scrm-field.field-name-name').first().innerText().catch(() => ''));
  if (!result.ok || shownCase === name) {
    throw friendly({ message: `Expected the case #${c.number} ("${name}") to be refused, but ${shownCase === name ? 'the site shows it' : 'the site says nothing of it'}.`, hint: 'The site refuses a case of a security group the user is not in: "You are not authorized to view this page."' });
  }
  // And the route goes back: the site leaves the refused record's address.
  const back = await waitForValue(async () => this.page.url(), (u) => !u.includes(c.id), budget(this));
  if (!back.ok) {
    throw friendly({ message: `Expected the site to leave the refused case #${c.number}, but it stays at ${back.value}.`, hint: 'After its refusal the site goes back from the record\'s address.' });
  }
  // The refusal is there: the site's late resize handler on this route change, if it threw (webship-js#700), and its
  // notifications store starting before its config while the route goes back (README, Console).
  allowResizeError(this, resizeMark);
  allowNotificationsError(this, resizeMark);
  // The site may log its refusal of that case's address: only those lines, for that case only.
  allowConsole(this, mark, [
    (l) => /^Failed to load resource: the server responded with a status of 40[13]\b/.test(l.message) && (l.url || '').includes(c.id),
  ]);
});

// ---------------------------------------------------------------------------
// After a scenario
// ---------------------------------------------------------------------------

// The cases a scenario made, removed by the managing user through the site's API. A failure to remove one is reported
// but does not fail the scenario; the Workspace's --tidy removes what is left (and what the site keeps of a removed
// case).
After(async function () {
  const made = this.suitecrm && this.suitecrm.made;
  if (!made || !made.size) return;
  for (const name of made) {
    try { await removeCases(this, name); } catch (err) { console.warn(`The case "${name}" a scenario made could not be removed: ${err.message}`); }
  }
  made.clear();
});

AfterAll(async function () {
  await disposeApi();
});
