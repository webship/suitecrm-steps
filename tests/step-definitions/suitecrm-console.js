'use strict';

// The browser's console on a SuiteCRM site: the lines the site itself logs that a suite lets through, and only those.
// This pack runs in webship-js's fail mode: a console error or an uncaught error fails the scenario. SuiteCRM 8 logs
// two of its own on pages that work (see the README's "Console"):
//
//   - its legacy layer's YUI bundle registers a window unload handler, which the browser refuses and reports on any
//     page with a session: "Permissions policy violation: unload is not allowed in this document." from
//     /legacy/cache/include/javascript/sugar_grp1_yui.js, line 4. This hook lets through exactly that line, after
//     each step, and counts it; any other line of that file, or this message from any other file, still fails;
//   - its Angular bundle throws on logging out: the log-out step lets that one through itself (suitecrm-session.steps.js);
//   - its resize handler throws on a route change, only under webship-js's timer tracking (webship-js#700): the four
//     steps that change the route let that one through themselves (allowResizeError below).
//
// The browser reports a line's place (its line number, an uncaught error's stack) to this hook, which webship-js's own
// list does not keep: the allowance checks it.

const { Before, BeforeStep, AfterStep, After } = require('@cucumber/cucumber');

const UNLOAD = 'Permissions policy violation: unload is not allowed in this document.';
const YUI = /\/legacy\/cache\/include\/javascript\/sugar_grp1_yui\.js(?:\?v=[A-Za-z0-9_-]+)?$/;

/** Listen to a page's console and uncaught errors, keeping each line's place. */
function listen(world, page) {
  if (!page || page.__suitecrmConsole) return;
  page.__suitecrmConsole = true;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const where = typeof m.location === 'function' ? m.location() : {};
    world.suitecrmConsole.push({ kind: 'console', message: m.text(), url: where.url || '', line: where.lineNumber });
  });
  page.on('pageerror', (e) => {
    world.suitecrmConsole.push({ kind: 'pageerror', message: String((e && e.message) || e), stack: String((e && e.stack) || ''), step: world.suitecrmStep || '', page: page.url() });
  });
}

Before(function () {
  this.suitecrmConsole = [];
  this.suitecrmAllowed = { unload: 0, logout: 0, resize: 0 };
  listen(this, this.page);
});

/** Is a line of webship-js's list the YUI unload notice, as the browser placed it (that file, its line 4)? */
function isUnloadNotice(world, l) {
  if (l.type !== 'console.error' || l.message !== UNLOAD || !YUI.test(l.url || '')) return false;
  return world.suitecrmConsole.some((c) => c.kind === 'console' && c.message === UNLOAD && YUI.test(c.url) && c.line === 4);
}

BeforeStep(function ({ pickleStep }) {
  this.suitecrmStep = pickleStep ? pickleStep.text : '';
});

/** The YUI unload notices the pages logged leave webship-js's list, counted; nothing else does. */
function dropUnloadNotices(world) {
  if (world.page) listen(world, world.page);
  const list = world._jsErrors;
  if (!Array.isArray(list)) return;
  const kept = [];
  for (const l of list) {
    if (isUnloadNotice(world, l)) { world.suitecrmAllowed.unload += 1; continue; }
    kept.push(l);
  }
  list.length = 0;
  list.push(...kept);
}

// After each step: that step's unload notices.
AfterStep(function () {
  dropUnloadNotices(this);
});

// What was let through, said in the report, so it stays in sight.
After(function () {
  const a = this.suitecrmAllowed || {};
  if (a.unload || a.logout || a.resize || a.notifications) {
    const parts = [];
    if (a.unload) parts.push(`${a.unload} unload notice${a.unload === 1 ? '' : 's'} of the legacy YUI bundle`);
    if (a.logout) parts.push(`${a.logout} log-out error${a.logout === 1 ? '' : 's'} of the Angular bundle`);
    if (a.resize) parts.push(`${a.resize} resize error${a.resize === 1 ? '' : 's'} on a route change (webship-js#700)`);
    if (a.notifications) parts.push(`${a.notifications} notifications store error${a.notifications === 1 ? '' : 's'} on a route change`);
    const text = `allowed: ${parts.join(', ')}`;
    if (typeof this.log === 'function') this.log(text);
    if (process.env.SUITECRM_CONSOLE_REPORT) console.log(`[suitecrm-steps] ${text}`);
  }
  if (process.env.SUITECRM_CONSOLE_DEBUG) {
    for (const c of this.suitecrmConsole || []) {
      if (c.kind === 'pageerror') console.log(`[suitecrm-steps] pageerror in "${c.step}" at ${c.page}: ${c.message} | ${c.stack.split('\n').slice(0, 5).join(' / ')}`);
    }
  }
});

/** The error SuiteCRM's resize handler throws on a route change under webship-js's timer tracking. */
const RESIZE_ERROR = "Cannot read properties of null (reading 'offsetHeight')";

/**
 * A mark of what a step has seen so far: webship-js's list and this hook's own, for allowResizeError().
 */
function stepMark(world) {
  return { list: (world._jsErrors || []).length, own: (world.suitecrmConsole || []).length };
}

/**
 * Let through, in a step that changes the site's route, the error SuiteCRM's resize handler throws when it runs after
 * its element is gone: that message, whose first frame is onResize in the site's /dist/main.<hash>.js, logged since the
 * mark, and nothing else. It shows only under webship-js's timer tracking (a plain Playwright run of the same route
 * changes shows none): https://github.com/webship/webship-js/issues/700. Remove it in a pack update once that is
 * settled. It is counted in the report.
 */
function allowResizeError(world, mark) {
  return allowPageError(world, mark, RESIZE_ERROR, /^\s*at \S*onResize \(https?:\/\/[^\s)]+\/dist\/main\.[0-9a-f]+\.js:\d+:\d+\)/, 'resize');
}

/** The error SuiteCRM's notifications store throws when it starts before its config is there. */
const NOTIFICATIONS_ERROR = "Cannot read properties of null (reading 'item')";

/**
 * Let through, in a step that changes the site's route (once its own assertions passed), the error SuiteCRM's
 * notifications store throws when it starts before its config has loaded: that message, whose first frame is
 * setupItemConfig in the site's /dist/main.<hash>.js, logged since the mark, and nothing else. Seen on CI runners only
 * (timing; no timer of the harness in its stack). It is counted in the report.
 */
function allowNotificationsError(world, mark) {
  return allowPageError(world, mark, NOTIFICATIONS_ERROR, /^\s*at \S*setupItemConfig \(https?:\/\/[^\s)]+\/dist\/main\.[0-9a-f]+\.js:\d+:\d+\)/, 'notifications');
}

/**
 * Let through the page errors of one message whose first stack frame matches, logged since the mark (this hook's own
 * record holds the stack; webship-js's list holds the message), and count them under the key.
 */
function allowPageError(world, mark, message, firstFrame, key) {
  const own = (world.suitecrmConsole || []).slice(mark.own).filter((c) => c.kind === 'pageerror' && c.message === message
    && firstFrame.test(c.stack.split('\n')[1] || ''));
  if (!own.length) return 0;
  const list = world._jsErrors;
  if (!Array.isArray(list)) return 0;
  let left = own.length;
  const kept = list.slice(0, mark.list);
  let allowed = 0;
  for (const l of list.slice(mark.list)) {
    if (left > 0 && l.type === 'pageerror' && l.message === message) { left -= 1; allowed += 1; continue; }
    kept.push(l);
  }
  list.length = 0;
  list.push(...kept);
  world.suitecrmAllowed = world.suitecrmAllowed || {};
  world.suitecrmAllowed[key] = (world.suitecrmAllowed[key] || 0) + allowed;
  return allowed;
}

/**
 * The two lines a route change of SuiteCRM's front end may log, each let through as above: the late resize handler
 * (webship-js#700) and the notifications store starting before its config. For the five steps that change the route.
 */
function allowRouteChange(world, mark) {
  return allowResizeError(world, mark) + allowNotificationsError(world, mark);
}

module.exports = { UNLOAD, YUI, RESIZE_ERROR, NOTIFICATIONS_ERROR, stepMark, allowResizeError, allowNotificationsError, allowRouteChange, dropUnloadNotices };
