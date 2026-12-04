'use strict';

// List step definitions: the case list and its search (the Filter's Subject, which matches the start of a case's
// subject). The list shows the cases the session may see.

const { When, Then, After } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, waitForValue, whoAmI, signInAs } = require('./suitecrm-helpers');
const { stepMark, allowRouteChange, dropUnloadNotices } = require('./suitecrm-console');

/** The subjects of the cases the list on screen shows. */
async function rows(page) {
  return (await page.locator('table tbody tr td.column-name').allInnerTexts().catch(() => [])).map(tidy).filter(Boolean);
}

/** Do something on the list and wait for the site's answer to the list's request. */
async function andTheList(world, action) {
  const page = world.page;
  await Promise.all([
    page.waitForResponse((r) => /\/api\/graphql/.test(r.url()) && r.request().method() === 'POST', { timeout: budget(world) }).catch(() => {}),
    action(),
  ]);
  await page.waitForTimeout(500);
}

/** Open the Filter of the case list on screen. */
async function openFilter(world) {
  const page = world.page;
  await page.locator('button').filter({ hasText: /^\s*Filter\s*$/ }).first().click();
  await page.locator('button').filter({ hasText: /^\s*Search\s*$/ }).first().waitFor({ state: 'visible', timeout: budget(world) });
}

/**
 * Open the case list, with no search: the cases the session may see.
 *
 * Example #1: When I open the case list
 * Example #2: When we open the case list
 * Example #3: And I open the case list
 * Example #4: Given I open the case list
 * Example #5: When open the case list
 *
 */
When(/^(I |we )*open the case list$/, async function (pronounCase) {
  const page = this.page;
  const mark = stepMark(this);
  await open(this, '#/cases');
  await page.locator('table').first().waitFor({ state: 'visible', timeout: budget(this) * 2 });
  // The list remembers its last search: the Filter's Clear and Search show them all.
  await openFilter(this);
  await page.locator('button').filter({ hasText: /^\s*Clear\s*$/ }).first().click();
  await andTheList(this, () => page.locator('button').filter({ hasText: /^\s*Search\s*$/ }).first().click());
  // The list is there: what the site's front end may log on this route change (README, Console).
  allowRouteChange(this, mark);
});

/**
 * Search the case list by the start of a case's subject (the Filter's Subject, then Search).
 *
 * Example #1: When I search the cases for "Export"
 * Example #2: When I search the cases for "The login"
 * Example #3: And we search the cases for "The release"
 * Example #4: When I search the cases for "Webship nothing matches this"
 * Example #5: When search the cases for "Attachments"
 *
 */
When(/^(I |we )*search the cases for "([^"]*)"$/, async function (pronounCase, words) {
  const page = this.page;
  const mark = stepMark(this);
  await open(this, '#/cases');
  await page.locator('table').first().waitFor({ state: 'visible', timeout: budget(this) * 2 });
  await openFilter(this);
  // The Subject box takes the words in place of the ones before (this search uses that box only). The Filter's Clear
  // is not pressed here: it resets the form a moment later, after the words could be typed.
  const box = page.locator('scrm-field.field-name-name input').first();
  const typed = await waitForValue(async () => { await box.fill(words); return box.inputValue(); }, (v) => v === words, budget(this));
  if (!typed.ok) throw friendly({ message: `The Filter's Subject box did not take "${words}".`, hint: 'The case list\'s Filter has a Subject box.' });
  // The list's own request for these words, and its answer: pressed again once if it does not come.
  const carries = (r) => /\/api\/graphql/.test(r.url()) && r.request().method() === 'POST' && (r.request().postData() || '').includes(JSON.stringify(words)) && /recordList/.test(r.request().postData() || '');
  const search = page.locator('button').filter({ hasText: /^\s*Search\s*$/ }).first();
  let answered = await Promise.all([page.waitForResponse(carries, { timeout: budget(this) }).then(() => true).catch(() => false), search.click()]).then((r) => r[0]);
  if (!answered && await search.isVisible().catch(() => false)) {
    answered = await Promise.all([page.waitForResponse(carries, { timeout: budget(this) }).then(() => true).catch(() => false), search.click()]).then((r) => r[0]);
  }
  if (!answered) throw friendly({ message: `The case list did not search for "${words}".`, hint: 'The Filter\'s Search sends the list\'s request with the Subject typed.' });
  // SuiteCRM keeps the list's last filter for the user, on the site: the scenario clears it again after it (below).
  const who = await whoAmI(this);
  if (who) this.suitecrm = Object.assign(this.suitecrm || {}, { searchedAs: who.username });
  await page.waitForTimeout(500);
  // The list answered: what the site's front end may log on this route change (README, Console).
  allowRouteChange(this, mark);
});

/**
 * Assert the case list on screen shows a case by its subject, or does not.
 *
 * Example #1: Then the case list should show "Exported reports have no date"
 * Example #2: Then the case list should not show "The release checklist of the site"
 * Example #3: And the case list should show "Webship test list"
 * Example #4: But the case list should not show "Attachments larger than 2 MB fail"
 * Example #5: Then the case list should show "The login page does not keep the user name"
 *
 */
Then(/^the case list should( not)? show "([^"]*)"$/, async function (notCase, name) {
  const result = await waitForValue(() => rows(this.page), (list) => list.includes(name) === !notCase, budget(this));
  if (!result.ok) {
    const names = (result.value || []).map((r) => `"${r}"`);
    throw friendly({
      message: notCase ? `Expected the case list not to show "${name}", but it does.` : `Expected the case list to show "${name}", but it shows ${names.length ? names.join(', ') : 'no case'}.`,
      hint: 'The list shows the cases of the security groups the session is in; the search matches the start of a subject.',
    });
  }
});

/**
 * Assert the case list on screen has no case.
 *
 * Example #1: Then the case list should be empty
 * Example #2: And the case list should be empty
 * Example #3: Then the case list should be empty
 * Example #4: But the case list should be empty
 * Example #5: Then the case list should be empty
 *
 */
Then(/^the case list should be empty$/, async function () {
  const result = await waitForValue(() => rows(this.page), (list) => list.length === 0, budget(this));
  if (!result.ok) throw friendly({ message: `Expected the case list to be empty, but it shows ${result.value.map((r) => `"${r}"`).join(', ')}.`, hint: 'Search for words no subject starts with.' });
});

/** Does a request save the user's UI preferences with a Cases list filter that holds no value? */
function savesClearedFilter(request) {
  const data = request.postData() || '';
  if (!/\/api\/graphql/.test(request.url()) || !data.includes('save-ui-user-preferences')) return false;
  try {
    const prefs = JSON.parse(data).variables.input.options.preferences;
    const filters = prefs['cases-listview-current-filters'] || {};
    return Object.values(filters).every((f) => Object.values((f.criteria && f.criteria.filters) || {})
      .every((field) => !(field.values || []).some((v) => v !== '' && v !== null)));
  } catch (_) { return false; }
}

/**
 * The case list's Filter cleared and searched, as a person does, and the site's own save of that (SuiteCRM saves the
 * list's filter for the user a moment later, in a request of its own): waited for, so the cleared filter is what the
 * site keeps.
 */
async function clearFilter(world) {
  const page = world.page;
  await open(world, '#/cases');
  await page.locator('table').first().waitFor({ state: 'visible', timeout: budget(world) * 2 });
  await openFilter(world);
  const saved = page.waitForResponse((r) => savesClearedFilter(r.request()), { timeout: budget(world) * 2 }).then(() => true).catch(() => false);
  await page.locator('button').filter({ hasText: /^\s*Clear\s*$/ }).first().click();
  await andTheList(world, () => page.locator('button').filter({ hasText: /^\s*Search\s*$/ }).first().click());
  if (!(await saved)) throw new Error('the site did not save the cleared filter');
}

// After a scenario that searched the case list: SuiteCRM keeps that search as the user's list filter on the site, and
// the next person to log in as that user would meet a filtered (or empty) list. The filter is cleared again, as that
// user, the way a person does (Filter, Clear, Search); what the site's front end logs on it goes through the same
// allowances as in the steps (README, Console). A failure is reported, not failed: --tidy resets the filter too.
After(async function () {
  const username = this.suitecrm && this.suitecrm.searchedAs;
  if (!username || !this.page) return;
  this.suitecrm.searchedAs = null;
  const mark = stepMark(this);
  try {
    const who = await whoAmI(this);
    if (!who || who.username !== username) {
      const users = (this.parameters && this.parameters.users) || {};
      const handle = Object.keys(users).find((h) => users[h] && users[h].username === username);
      if (!handle) return;
      await signInAs(this, handle);
    }
    await clearFilter(this);
  } catch (err) {
    console.warn(`The case list's filter of ${username} could not be cleared after the scenario: ${String(err.message || err).split('\n')[0]}`);
  } finally {
    allowRouteChange(this, mark);
    dropUnloadNotices(this);
  }
});
