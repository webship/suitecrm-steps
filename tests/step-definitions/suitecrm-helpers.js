'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds the plumbing the steps use and that
// another pack can require instead of copying: the wait budget, friendly errors, URL building, the users registry,
// logging in, the site's REST API (V8) as the managing user (for the test content a scenario makes and removes, and the
// cases the steps find by name), and the console lines a refusal a suite asks for on purpose may leave.
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `waitForPageLoad`, `friendly`) so the steps behave
// like the core webship-js steps.

const fs = require('fs');
const path = require('path');
const { gotoUrl, waitForPageLoad, friendly } = require('webship-js/tests/step-definitions/webship');

/** The per-assertion wait budget: `minWaitTime.page` from cucumber.js, at least 15 seconds (the site is a big app). */
function budget(world) {
  return Math.max((world && world.minWaitTime && world.minWaitTime.page) || 0, 15000);
}

/** Escape a literal string for use in a RegExp. */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A RegExp that matches the whole text (ignoring surrounding space and case). */
function exactly(text) {
  return new RegExp('^\\s*' + escapeRegExp(text) + '\\s*$', 'i');
}

/** Collapse runs of white space and trim. */
function tidy(text) {
  return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
}

/** Run an action and rethrow its failure as a friendly error. */
async function actOrExplain(label, target, fn, hint) {
  try {
    return await fn();
  } catch (err) {
    if (err && err.stack === err.message && /Hint:/.test(err.message)) throw err;
    throw friendly({ action: label, target, cause: err, hint });
  }
}

/** Poll a reader until its value satisfies a test, and return the last value read. */
async function waitForValue(read, test, timeout) {
  const deadline = Date.now() + timeout;
  let value;
  for (;;) {
    try { value = await read(); } catch { value = undefined; }
    if (value !== undefined && test(value)) return { ok: true, value };
    if (Date.now() >= deadline) return { ok: false, value };
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** The site root without a trailing slash. */
function siteRoot(world) {
  return String(world.launchUrl).replace(/\/+$/, '');
}

/** Join the site root and a path with exactly one slash. Absolute URLs pass through. */
function siteUrl(world, url) {
  if (!url) return siteRoot(world);
  if (/^https?:\/\//i.test(url)) return url;
  return siteRoot(world) + '/' + String(url).replace(/^\/+/, '');
}

/** Accept the "leave this page?" question the browser asks once a form was edited. */
function acceptLeaving(page) {
  if (page.__suitecrmDialogs) return;
  page.__suitecrmDialogs = true;
  page.on('dialog', (d) => { if (d.type() === 'beforeunload') d.accept().catch(() => {}); });
}

/**
 * Open a route of the site (its pages are routes after a #: `#/cases`, `#/cases/record/<id>`) and wait for it to
 * settle. The site is one page: a route changes without a page load, so the steps wait for the content they need.
 */
async function open(world, route) {
  acceptLeaving(world.page);
  const url = /^#/.test(route) ? siteRoot(world) + '/' + route : siteUrl(world, route);
  await gotoUrl(world.page, url);
  await world.page.waitForSelector('body', { state: 'attached', timeout: budget(world) });
  await waitForPageLoad(world.page, (world.minWaitTime && world.minWaitTime.page) || 3000);
}

/** The messages the site shows at the top of a page ("You are not authorized …", "There are validation errors …"). */
async function alerts(page) {
  return (await page.locator('.alert').allInnerTexts().catch(() => [])).map((t) => tidy(t.replace(/×\s*$/, ''))).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Users and the session
// ---------------------------------------------------------------------------

/**
 * A user of the `users` registry in cucumber.js: its user name (the site logs in with it), its password and the full
 * name the site shows.
 *
 * @returns {{username: string, password: string, name: string}}
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const entry = users[handle];
  if (!entry) {
    throw friendly({
      message: `The account "${handle}" is not in the users registry. Known accounts: ${Object.keys(users).join(', ') || '(none)'}.`,
      hint: `Add it to worldParameters.users in cucumber.js: users: { ${handle}: { username: '${handle}', password: process.env.SUITECRM_${handle.toUpperCase()}_PASSWORD, name: '...' } }. The account itself is made once by the build of the site, never by a feature.`,
    });
  }
  const password = typeof entry === 'string' ? entry : entry.password;
  if (!password) {
    throw friendly({ message: `The account "${handle}" has no password in the users registry.`, hint: `Set worldParameters.users.${handle}.password in cucumber.js, from an environment variable.` });
  }
  return { username: entry.username || handle, password, name: entry.name || '' };
}

/** A person named in a step: a handle of the registry, a full name, or a user name; its user name and full name. */
function personNamed(world, who) {
  const users = (world.parameters && world.parameters.users) || {};
  if (users[who]) { const u = resolveUser(world, who); return { username: u.username, name: u.name }; }
  for (const handle of Object.keys(users)) {
    const u = users[handle];
    if (u && (tidy(u.name).toLowerCase() === tidy(who).toLowerCase() || String(u.username).toLowerCase() === who.toLowerCase())) return { username: u.username || handle, name: u.name || '' };
  }
  return { username: who, name: who };
}

/**
 * Who the browser's session is, asked of the site without moving the page (its own session status): the user's full
 * name and user name; null for a visitor.
 */
async function whoAmI(world) {
  const r = await world.context.request.get(siteUrl(world, '/session-status'), { ignoreHTTPSErrors: true, failOnStatusCode: false }).catch(() => null);
  if (!r || r.status() !== 200) return null;
  const data = await r.json().catch(() => null);
  if (!data || !data.active || !data.userName) return null;
  return { name: tidy(`${data.firstName || ''} ${data.lastName || ''}`), username: String(data.userName) };
}

/** Does a session stand for an account: its full name, its user name, or a handle's. */
function isAccount(session, user) {
  if (!session) return false;
  const want = [tidy(user.name).toLowerCase(), String(user.username || '').toLowerCase()].filter(Boolean);
  return want.includes(session.name.toLowerCase()) || want.includes(session.username.toLowerCase());
}

/** Forget the browser's session: the site's cookies and what it keeps in the browser's storage. */
async function dropSession(world) {
  const page = world.page;
  if (page.url().startsWith(siteRoot(world))) {
    await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* none */ } }).catch(() => {});
  }
  if (page.url() !== 'about:blank') await page.goto('about:blank').catch(() => {});
  const host = new URL(siteRoot(world)).hostname;
  const keep = (await world.context.cookies()).filter((c) => c.domain.replace(/^\./, '') !== host);
  await world.context.clearCookies();
  if (keep.length) await world.context.addCookies(keep);
}

/** Fill and submit the login form with a user name and a password. It asserts nothing. */
async function submitLogin(world, username, password) {
  const page = world.page;
  await open(world, '#/Login');
  await actOrExplain('fill in the login form for', username, async () => {
    await page.locator('input[name="username"]').waitFor({ state: 'visible', timeout: budget(world) });
    await page.locator('input[name="username"]').fill(username);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('#login-button').click();
  }, 'The login form (Username, Password and its "Log In" button) did not show at #/Login.');
  await waitForValue(async () => (await alerts(page)).length > 0 || !/#\/Login/i.test(page.url()), (v) => v, budget(world));
}

/**
 * Log in with an account of the users registry and make sure the session is that account's: through the login form,
 * unless the session already is.
 */
async function signInAs(world, handle) {
  const user = resolveUser(world, handle);
  if (isAccount(await whoAmI(world), user)) {
    if (!world.page.url().startsWith(siteRoot(world))) await open(world, '#/home');
    return;
  }
  await dropSession(world);
  await submitLogin(world, user.username, user.password);
  const result = await waitForValue(() => whoAmI(world), (s) => isAccount(s, user), budget(world));
  if (!result.ok) {
    const said = (await alerts(world.page)).join(' ');
    throw friendly({
      message: `Logging in as "${handle}" (user name "${user.username}") did not work${said ? `: the site says "${said}"` : `; the page is ${world.page.url()}`}.`,
      hint: 'Check the user name and the password of this account in worldParameters.users of cucumber.js, and that the account exists on the site and is active.',
    });
  }
}

// ---------------------------------------------------------------------------
// The site's REST API (V8), as the managing user
// ---------------------------------------------------------------------------

let apiContext = null;
let token = null;

/** The managing user's client (its id and secret), from the file cucumber.js names: never printed. */
function managerClient(world) {
  const file = path.resolve((world.parameters && world.parameters.managerClient) || '.suitecrm-manager-client.json');
  let data = null;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = null; }
  if (!data || !data.clientId || !data.clientSecret) {
    throw friendly({
      message: `The managing user's API client is not in ${file}.`,
      hint: 'The build of the site writes it (.github/scripts/build-ddev-site.sh, or the Workspace\'s testing setup): an OAuth2 client with client credentials, assigned to the managing user. Set worldParameters.managerClient (or SUITECRM_MANAGER_CLIENT) to its file.',
    });
  }
  return data;
}

/**
 * A call of the site's REST API (V8) as the managing user, with its own request context and a token of its client: it
 * makes and removes the test content and finds the cases the steps name, and never touches the browser's session.
 */
/**
 * A request of the API context that did not answer (the site down, a reset): the error again with its first line only.
 * Playwright's message carries the request's call log, its headers with it (the token), which never goes to a log.
 */
async function quietly(what, request) {
  try {
    return await request();
  } catch (err) {
    const first = String((err && err.message) || err).split('\n')[0].replace(/Bearer\s+\S+/g, 'Bearer …');
    throw friendly({ message: `The site's API did not answer ${what}: ${first}`, hint: 'Is the site up at the address cucumber.js opens?' });
  }
}

async function api(world, method, route, body) {
  if (!apiContext) {
    const { request } = require('playwright');
    apiContext = await request.newContext({ ignoreHTTPSErrors: true });
  }
  if (!token) {
    const c = managerClient(world);
    const r = await quietly('the token request', () => apiContext.post(siteUrl(world, '/legacy/Api/access_token'), {
      form: { grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret },
      failOnStatusCode: false,
    }));
    const data = await r.json().catch(() => null);
    if (!r.ok() || !data || !data.access_token) {
      throw friendly({ message: `The site refused the managing user's API client (${r.status()}).`, hint: 'The client\'s file must be the one the build of the site wrote for it; the site keeps only a hash of its secret.' });
    }
    token = data.access_token;
  }
  const r = await quietly(`${method} ${String(route).split('?')[0]}`, () => apiContext.fetch(siteUrl(world, '/legacy/Api/V8/' + String(route).replace(/^\/+/, '')), {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.api+json', 'Content-Type': 'application/vnd.api+json' },
    data: body === undefined ? undefined : JSON.stringify(body),
    failOnStatusCode: false,
  }));
  const text = await r.text().catch(() => '');
  if (r.status() === 401) { token = null; }
  if (r.status() >= 400) {
    let detail = '';
    try { detail = JSON.parse(text).errors.detail; } catch { detail = ''; }
    throw friendly({ message: `The site's API refused ${method} ${String(route).split('?')[0]} for the managing user (${r.status()}${detail ? ': ' + detail : ''}).`, hint: 'The managing user must be an administrator of the site, with its API client in the file cucumber.js names.' });
  }
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

/** The end of the managing user's request context. */
async function disposeApi() {
  if (apiContext) { await apiContext.dispose().catch(() => {}); apiContext = null; token = null; }
}

/** The cases of a name (not removed), as the managing user finds them: id, number, name. */
async function findCases(world, name) {
  const data = await api(world, 'GET', `module/Cases?filter[name][eq]=${encodeURIComponent(name)}&fields[Cases]=name,case_number,status`);
  return ((data && data.data) || []).filter((c) => c.attributes && c.attributes.name === name).map((c) => ({ id: c.id, name: c.attributes.name, number: c.attributes.case_number }));
}

/** The one case of a name, or a friendly error. */
async function caseNamed(world, name) {
  const found = await findCases(world, name);
  if (!found.length) throw friendly({ message: `There is no case "${name}" the managing user can find.`, hint: 'Make it first with Given there is a case "…", or name a case of the sample content.' });
  return found[0];
}

/** The id of an account by its name. */
async function accountId(world, name) {
  const data = await api(world, 'GET', `module/Accounts?filter[name][eq]=${encodeURIComponent(name)}&fields[Accounts]=name`);
  const hit = ((data && data.data) || [])[0];
  if (!hit) throw friendly({ message: `The site has no account "${name}".`, hint: 'worldParameters.account in cucumber.js names the account a case is made for.' });
  return hit.id;
}

/** Remember the name of a case a scenario made, so the After hook removes it. */
function remember(world, name) {
  world.suitecrm = world.suitecrm || {};
  world.suitecrm.made = world.suitecrm.made || new Set();
  world.suitecrm.made.add(name);
}

/** Remove the cases of a name, as the managing user. */
async function removeCases(world, name) {
  for (const c of await findCases(world, name)) await api(world, 'DELETE', `module/Cases/${c.id}`);
}

// ---------------------------------------------------------------------------
// Console lines a refusal may leave
// ---------------------------------------------------------------------------

/** A mark of the console lines webship-js has collected so far in the scenario. */
function consoleMark(world) {
  return (world._jsErrors || []).length;
}

/**
 * Let through the console lines a refusal asked for on purpose leaves, and only those: of the lines collected since
 * the mark, the ones each test matches (a test is a function of a line: { type, message, url }). Any other line stays,
 * and fails the scenario as webship-js reports it.
 */
function allowConsole(world, mark, tests) {
  const list = world._jsErrors;
  if (!Array.isArray(list)) return 0;
  const kept = list.slice(0, mark);
  let allowed = 0;
  for (const line of list.slice(mark)) {
    if (tests.some((t) => t(line))) { allowed += 1; continue; }
    kept.push(line);
  }
  list.length = 0;
  list.push(...kept);
  return allowed;
}

module.exports = {
  budget,
  escapeRegExp,
  exactly,
  tidy,
  actOrExplain,
  waitForValue,
  siteRoot,
  siteUrl,
  acceptLeaving,
  open,
  alerts,
  resolveUser,
  personNamed,
  whoAmI,
  isAccount,
  dropSession,
  submitLogin,
  signInAs,
  api,
  disposeApi,
  findCases,
  caseNamed,
  accountId,
  remember,
  removeCases,
  consoleMark,
  allowConsole,
};
