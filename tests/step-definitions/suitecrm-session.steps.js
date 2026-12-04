'use strict';

// Session step definitions: logging in with the users registry, the login form and its refusal, logging out, and who
// the session is.
//
// The other step files: suitecrm-cases.steps.js (test content, a new case, one case and what a person does on it, what
// a user may not see or do) and suitecrm-lists.steps.js (the case list and its search).

const { Given, When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, open, alerts, waitForValue, resolveUser, whoAmI, isAccount, dropSession, submitLogin, signInAs, siteRoot,
  consoleMark, allowConsole,
} = require('./suitecrm-helpers');
const { stepMark, allowNotificationsError } = require('./suitecrm-console');

/**
 * Log in with an account of the users registry in cucumber.js (`worldParameters.users`), by its handle, and make sure
 * the session is that account's: through the login form, unless the session already is.
 *
 * Example #1: Given I am a logged in user with the "developer" user
 * Example #2: Given I am a logged in user with the "owner" user
 * Example #3: Given we are a logged in user with the "sales" user
 * Example #4: And I am a logged in user with the "viewer" user
 * Example #5: When I am a logged in user with the "owner" user
 *
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const mark = stepMark(this);
  await signInAs(this, handle);
  // Signed in: the notifications store starting before its config on the way in (README, Console).
  allowNotificationsError(this, mark);
});

/**
 * Log in through the form with the user name and the password of an account of the users registry, and assert nothing:
 * the step to use when the scenario is about the login itself.
 *
 * Example #1: When I log in with the "developer" user
 * Example #2: When I log in with the "owner" user
 * Example #3: When we log in with the "sales" user
 * Example #4: And I log in with the "viewer" user
 * Example #5: When log in with the "owner" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = resolveUser(this, handle);
  await dropSession(this);
  const mark = stepMark(this);
  await submitLogin(this, user.username, user.password);
  // Only once the session is the account's: the notifications store starting before its config on the way in
  // (README, Console). A login that did not go through lets nothing through.
  if (isAccount(await whoAmI(this), user)) allowNotificationsError(this, mark);
});

/**
 * Fill in the login form with a user name and a password as typed in the step, and submit it. It asserts nothing.
 *
 * Example #1: When I log in as "developer" with the password "not-the-right-password"
 * Example #2: When I log in as "nobody" with the password "whatever"
 * Example #3: When we log in as "sales" with the password "wrong"
 * Example #4: And I log in as "owner" with the password "wrong-password"
 * Example #5: When log in as "developer" with the password "x"
 *
 */
When(/^(I |we )*log in as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, username, password) {
  await dropSession(this);
  this.suitecrm = Object.assign(this.suitecrm || {}, { loginMark: consoleMark(this) });
  await submitLogin(this, username, password);
});

/**
 * Forget the browser's session: a visitor.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await dropSession(this);
});

/**
 * Log out through the site (the user menu's "Logout", behind the user icon at the top right), and wait until the
 * session is a visitor's.
 *
 * Example #1: When I log out
 * Example #2: When we log out
 * Example #3: And I log out
 * Example #4: Then I log out
 * Example #5: When log out
 *
 */
When(/^(I |we )*log out$/, async function (pronounCase) {
  if (!(await whoAmI(this))) return;
  const routeMark = stepMark(this);
  if (!this.page.url().startsWith(siteRoot(this))) await open(this, '#/home');
  const page = this.page;
  const mark = consoleMark(this);
  const marked = (this.suitecrmConsole || []).length;
  const toggle = page.locator('a.dropdown-toggle.primary-global-link:has(scrm-image[image="user"])').first();
  await toggle.waitFor({ state: 'visible', timeout: budget(this) });
  await toggle.click();
  await page.locator('a.global-links-sublink:visible', { hasText: /^\s*Logout\s*$/ }).first().click();
  await page.locator('input[name="username"]').waitFor({ state: 'visible', timeout: budget(this) }).catch(() => {});
  const result = await waitForValue(() => whoAmI(this), (w) => !w, budget(this));
  if (!result.ok) throw friendly({ message: 'Logged out, but the session is still an account\'s.', hint: 'The user menu (the user icon at the top right) has "Logout".' });
  if (!(await page.locator('input[name="username"]').isVisible().catch(() => false))) {
    throw friendly({ message: `Logged out, but the login form did not come back (the page is ${page.url()}).`, hint: 'After "Logout" the site shows its login form.' });
  }
  // SuiteCRM's Angular bundle throws once on logging out, with the logout done (the session gone, the login form
  // back): that error, from that bundle, logged during this step, and nothing else.
  const own = (this.suitecrmConsole || []).slice(marked).filter((c) => c.kind === 'pageerror' && c.message === LOGOUT_ERROR
    && /^\s*at [^\n]*\(?https?:\/\/[^\s)]+\/dist\/main\.[0-9a-f]+\.js:\d+:\d+\)?/m.test(c.stack.split('\n').slice(1, 2).join('\n')));
  if (own.length) {
    let left = own.length;
    const allowed = allowConsole(this, mark, [(l) => l.type === 'pageerror' && l.message === LOGOUT_ERROR && left-- > 0]);
    this.suitecrmAllowed = this.suitecrmAllowed || {};
    this.suitecrmAllowed.logout = (this.suitecrmAllowed.logout || 0) + allowed;
  }
  // The session gone and the form back (above): the notifications store starting before its config on the route
  // change (README, Console).
  allowNotificationsError(this, routeMark);
});

/** The error SuiteCRM's Angular bundle throws on logging out. */
const LOGOUT_ERROR = "Cannot read properties of undefined (reading 'forEach')";

/**
 * Assert who the session is: an account's full name, or a handle of the users registry.
 *
 * Example #1: Then I should be logged in as "Developer Test"
 * Example #2: Then I should be logged in as "owner"
 * Example #3: And I should be logged in as "Viewer Test"
 * Example #4: Then we should be logged in as "sales"
 * Example #5: Then should be logged in as "Owner Test"
 *
 */
Then(/^(I |we )*should be logged in as "([^"]*)"$/, async function (pronounCase, who) {
  const users = (this.parameters && this.parameters.users) || {};
  const user = users[who] ? resolveUser(this, who) : { name: who, username: who };
  const result = await waitForValue(() => whoAmI(this), (s) => isAccount(s, user), budget(this));
  if (!result.ok) {
    throw friendly({
      message: result.value ? `Expected the session to be "${who}", but it is "${result.value.name}".` : `Expected the session to be "${who}", but nobody is logged in.`,
      hint: 'The site\'s session status names the user: its full name ("Developer Test") or its user name.',
    });
  }
});

/**
 * Assert that nobody is logged in.
 *
 * Example #1: Then I should not be logged in
 * Example #2: Then we should not be logged in
 * Example #3: And I should not be logged in
 * Example #4: But I should not be logged in
 * Example #5: Then should not be logged in
 *
 */
Then(/^(I |we )*should not be logged in$/, async function (pronounCase) {
  const result = await waitForValue(() => whoAmI(this), (w) => !w, budget(this));
  if (!result.ok) throw friendly({ message: `Expected nobody to be logged in, but the session is "${result.value.name}"'s.`, hint: 'Use Given I am not logged in, or log out first.' });
});

/**
 * Assert that the login just submitted was refused with a message ("Login credentials incorrect, please try again.").
 * The site logs its refusal of the login request in the browser's console (a 401): this step lets through exactly that
 * line, logged since the login was submitted, and nothing else.
 *
 * Example #1: Then the login should be refused with "Login credentials incorrect, please try again."
 * Example #2: Then the login should be refused with "Login credentials incorrect"
 * Example #3: And the login should be refused with "Login credentials incorrect, please try again."
 * Example #4: Then the login should be refused with "credentials incorrect"
 * Example #5: Then the login should be refused with "Login credentials incorrect, please try again."
 *
 */
Then(/^the login should be refused with "([^"]*)"$/, async function (text) {
  const read = async () => (await alerts(this.page)).join(' ');
  const result = await waitForValue(read, (v) => v.toLowerCase().includes(text.toLowerCase()), budget(this));
  if (!result.ok || (await this.page.locator('input[name="username"]').count()) === 0) {
    throw friendly({
      message: `Expected the login to be refused with "${text}", but the page does not say so (${result.value ? `it says "${result.value}"` : this.page.url()}).`,
      hint: 'Use it right after "I log in as … with the password …". A login that worked shows no refusal.',
    });
  }
  const mark = (this.suitecrm && this.suitecrm.loginMark) || 0;
  allowConsole(this, mark, [
    (l) => /^Failed to load resource: the server responded with a status of 401\b/.test(l.message) && /\/login(?:[?#].*)?$/.test(l.url || ''),
  ]);
});
