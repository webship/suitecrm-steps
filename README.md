<p align="center"><img src="https://raw.githubusercontent.com/webship/suitecrm-steps/2.0.x/assets/logo.png" alt="SuiteCRM logo" width="184"></p>

# suitecrm-steps

[![Test](https://github.com/webship/suitecrm-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/suitecrm-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/suitecrm-steps) · [GitHub](https://github.com/webship/suitecrm-steps) · [Issues](https://github.com/webship/suitecrm-steps/issues) · [Releases](https://github.com/webship/suitecrm-steps/releases) · [Docs](https://webship.co/docs/webship-js/2.0.x/suitecrm-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing SuiteCRM 8, the open-source CRM, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers the cases of a CRM:

- **logging in and out**: a user of the users registry by its handle (SuiteCRM logs in with the user name), the login
  form, a refused login, who the session is, logging out;
- **a new case**: the site's own form (Cases, Create);
- **one case**: an update on its thread, its status and its assignee, each through SuiteCRM's own fields; and what its
  page shows: its status, its assignee and its thread's updates by their authors;
- **the case list**: the cases the session may see, and the search by the start of a subject;
- **what a user may not see or do**: a case of a security group the user is not in ("You are not authorized to view
  this page."), and a case a user whose role only reads cases may not change.

The steps make and remove their test content through SuiteCRM's own REST API (V8), as the managing user (an
administrator of the site) with its own OAuth2 client: a case made for the suite's account, removed after the scenario.
The steps also find the cases they name that way. The Webship Workspace's `cmd-tools-suitecrm-cli.sh <site> --tidy`, or
the build script's `TIDY_ONLY=1`, removes what a stopped run left, for good.

No step phrase names the platform: a scenario reads `When I post the update "…" on the case` and
`Then I should be refused the case "…"`.

CI builds a real SuiteCRM site with [DDEV](https://ddev.com) on the runner (SuiteCRM 8.10.2 from its release archive,
checked against a pinned sha256, installed by SuiteCRM's own install command, on Apache, PHP 8.3 and MariaDB 11.4, with
the security groups, roles and users of the suite and the sample cases). It runs the whole suite against it twice on
every push and pull request, removes what each run left and checks the site then holds what it held before, then runs
the assertions that must fail; see [The test site](#the-test-site) and
[`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Every scenario starts by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "developer" user` | Logs in as an account of the users registry, by its handle, through the login form unless the session already is that account's |
| `When I log in with the "developer" user` | Fills and submits the login form with the account's user name and password, and asserts nothing: for scenarios about the login itself |
| `When I log in as "developer" with the password "wrong"` | The login form, with a user name and a password as typed |
| `Given I am not logged in` | The browser forgets its session |
| `When I log out` | Logs out through the user menu's "Logout" (the user icon at the top right), and checks the session is gone and the login form is back |
| `Then I should be logged in as "Developer Test"` | The session is the account's: its full name, or a handle |
| `Then I should not be logged in` | The session is a visitor's |
| `Then the login should be refused with "Login credentials incorrect, please try again."` | The login was refused with that message |

```gherkin
Scenario: A user logs in through the form and out again
  Given I am not logged in
  When I log in with the "developer" user
  Then I should be logged in as "Developer Test"
  When I log out
  Then I should not be logged in
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), curl, python3, and Node.js 24 or later with npm. SuiteCRM and
its database run in DDEV's containers.

**1. The site.** The pack's own build script (the one CI runs) makes the site in a DDEV project: SuiteCRM 8.10.2 from
its release archive (sha256 `ac4693d10ea2…`), SuiteCRM's own install command, the OAuth2 keys of its API, the security
groups Support and Sales, the roles "Case agent" and "Case viewer", the four accounts of [Test users](#test-users), the
sample cases (see [The test site](#the-test-site)), and the managing user's OAuth2 client, whose id and secret it writes
to `.suitecrm-manager-client.json` in the pack (only its owner reads it; git ignores it).

```bash
git clone https://github.com/webship/suitecrm-steps.git
SITE_DIR="$PWD/suitecrm-site" suitecrm-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://suitecrmsteps.ddev.site`. In the [Webship Workspace](https://github.com/webship/workspace)
(container-based, DDEV by default), its SuiteCRM plugin builds the same site in a sites folder, on DDEV, Docker
Compose, Podman or Kubernetes, and wires this pack into the testing setup of the site (the managing user's client
included):

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-suitecrm
bash core/scripts/plugins.sh --activate suitecrm --with-needs
bash core/scripts/plugins.sh --install suitecrm --with-needs
bash dev/cmd-suitecrm-project.sh crm --install --add-users --sample-content
bash dev/cmd-tools-testing.sh crm --run
```

**2. A test project.**

```bash
mkdir crm-tests && cd crm-tests
npm init -y
npm install --save-dev webship-js @webship-js/suitecrm-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/suitecrm-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://suitecrmsteps.ddev.site',
  // The user that makes and removes test content through the site's API (an administrator), and the file of its own
  // OAuth2 client (client credentials): {"clientId": "…", "clientSecret": "…"}, readable by its owner only.
  manager: process.env.MANAGER || 'owner',
  managerClient: process.env.SUITECRM_MANAGER_CLIENT || '.suitecrm-manager-client.json',
  // The account a case is made for (SuiteCRM asks every case for one).
  account: process.env.ACCOUNT || 'Webship Customer',
  users: {
    owner: { username: 'owner', password: process.env.SUITECRM_OWNER_PASSWORD, name: 'Owner Test' },
    developer: { username: 'developer', password: process.env.SUITECRM_DEVELOPER_PASSWORD, name: 'Developer Test' },
    sales: { username: 'sales', password: process.env.SUITECRM_SALES_PASSWORD, name: 'Sales Test' },
    viewer: { username: 'viewer', password: process.env.SUITECRM_VIEWER_PASSWORD, name: 'Viewer Test' },
  },
  javascript: { mode: process.env.WEBSHIP_JS_ERROR_MODE || 'fail', levels: ['error'], beforeScenario: false, afterScenario: true },
  // … webship-js's own parameters (minWaitTime, screenshot …)
},
```

On a site the build script did not make, an administrator makes the managing user's client in SuiteCRM (Admin, OAuth2
Clients and Tokens, a client credentials client assigned to that user) and writes its id and secret into that file. This
repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. Run.**

```bash
npx cucumber-js                                    # every feature
npx cucumber-js tests/features/cases.feature       # one feature
CUCUMBER_TAGS=@permissions npx cucumber-js         # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/suitecrm-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-suitecrm`](https://webship.co/docs/webship-workspace/1.0.x/plugins/suitecrm) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-suitecrm#install).

## Steps

### Test content

| Step | What it does |
| --- | --- |
| `Given there is a case "Webship test work"` | The managing user makes a case through the site's API, for the account of `cucumber.js`: status New, nobody assigned. A case of the name a stopped run left goes first; it goes after the scenario |
| `Given there is no case "Webship test made"` | Removes any case of that name, as the managing user |

### A new case

| Step | What it does |
| --- | --- |
| `When I create a case "Webship test made"` | The site's form (Cases, Create), as the session's user: the subject, the account of `cucumber.js` and, `with the description "…"`, a description; then Save. It goes after the scenario |

### One case

| Step | What it does |
| --- | --- |
| `When I open the case "Exported reports have no date"` | Opens a case by its subject |
| `When I post the update "…" on the case` | The thread's box under Updates, and Submit |
| `When I set the status of the case to "Pending Input"` | Edit, then State and Status, then Save: New, Assigned, Pending Input (Open), Closed, Rejected, Duplicate (Closed) |
| `When I assign the case to "Owner Test"` | Edit, then Assigned to: a user by name, or `"nobody"`; then Save |
| `Then the status of the case should be "New"` | Its status |
| `Then the case should be assigned to "Developer Test"` | Its assignee (`should not be assigned` for nobody) |
| `Then the case should show the update "…" by "Owner Test"` | An update of its thread, by its author |

### The case list

| Step | What it does |
| --- | --- |
| `When I open the case list` | The case list, its Filter cleared: the cases the session may see |
| `When I search the cases for "Export"` | The Filter's Subject box, then Search: the cases whose subject starts with the words |
| `Then the case list should show "…"` | A case of the list on screen, by its subject (`should not show` for the opposite) |
| `Then the case list should be empty` | No case |

### What a user may not see or do

| Step | What it does |
| --- | --- |
| `Then I should be refused the case "…"` | The site refuses the case: "You are not authorized to view this page." for a user not in its security groups, and its route goes back from the record |
| `Then I should not be able to change the case` | The case offers no Edit |

```gherkin
Scenario: A case of a security group the user is not in
  Given I am a logged in user with the "developer" user
  Then I should be refused the case "The release checklist of the site"
```

## Console

This pack's own suite runs in webship-js's `fail` mode: a JavaScript error or a console error fails the scenario
(warnings are not read: SuiteCRM's Angular front end warns "Unsatisfied version … shared singleton module" on every
page). The lines below are SuiteCRM's own, and the pack lets each through only where it comes from, matched exactly,
and counts it in the scenario's report ("allowed: 1 unload notice of the legacy YUI bundle, …"). Anything else fails. Each was reported and agreed before it was
allowed.

| Line | Where it comes from | Where it is allowed, and why |
| --- | --- | --- |
| console error `Permissions policy violation: unload is not allowed in this document.` from `/legacy/cache/include/javascript/sugar_grp1_yui.js` (line 4, any `?v=` hash) | SuiteCRM's legacy YUI bundle adds an unload listener, which the browser's default policy refuses, on every page while signed in | After any step, by a hook: that message from that file and line only; any other error of that file fails |
| page error `Cannot read properties of undefined (reading 'forEach')`, its first frame in `/dist/main.<hash>.js` | SuiteCRM's Angular bundle, once, on logging out, with the logout done | In `When I log out` only, logged during that step; the step still checks the session is gone and the login form is back |
| page error `TypeError: Cannot read properties of null (reading 'offsetHeight')`, its first frame `onResize` in `/dist/main.<hash>.js` | SuiteCRM's Angular bundle: a resize handler that runs late, after a route change, on an element already gone | In the five steps that change the route (`I open the case`, `I create a case`, `I should be refused the case`, `I open the case list`, `I search the cases for`), logged since that step began |
| page error `Cannot read properties of null (reading 'item')`, its first frame `setupItemConfig` in `/dist/main.<hash>.js` | SuiteCRM's Angular bundle, on a route change, a login or a logout included (SuiteCRM's notifications store starts before its config has loaded); seen on CI runners and, rarely, locally, with no timer of the harness in its stack | In the five route-changing steps and in `I am a logged in user with the "…" user`, `I log in with the "…" user` and `I log out`, after each step's own checks (the session is the account's; the session gone and the form back), logged since that step began |
| `Failed to load resource: … 401` for `<site>/login` | The site's refusal of a wrong password | In `Then the login should be refused with "…"`, since the login was submitted |
| `Failed to load resource: … 401` or `403` for an address holding the case's id | The site's refusal of a case of another security group | In `Then I should be refused the case "…"`, for that case's address only |

**Only in Playwright's Chromium.** These lines were found by Playwright's own Chromium (headless, as CI runs it). The
same screens opened in Chrome through the Playwright MCP browser logged none of the first three.

**Timing under the harness.** The resize error and the notifications store error show only under webship-js and on
CI runners: both come from SuiteCRM's front end catching up after a route change.

**The resize error and webship-js's timers.** The third line shows only when webship-js tracks the page's timers (its
smart wait wraps `setTimeout`): its stack runs through that wrapper. The same steps in plain Playwright, without
webship-js, logged it 0 times in 3 rounds, also with viewport changes. The wrapper was checked against plain
`setTimeout` in a real page and behaves the same in all 8 checks (a cleared timer does not run, whether cleared
directly, from another timer or through a saved reference; extra arguments and `this` kept; string callbacks run and are
cancelled; the id is a number; the delay is unchanged), so it is a timing difference, not a fault of the wrapper:
[webship/webship-js#700](https://github.com/webship/webship-js/issues/700) looks into it. The notifications store error is not from a timer (its stack holds none of the harness's), so it is a second example of
the timing difference there, not of the wrapper. The allowances go when that is settled.

No scenario turns JavaScript errors off.

## Rules of a suite

- Log in by a handle of the users registry; never write a password into a feature.
- Never create or remove a user, a security group or a role in a suite: they are configuration, made by the build of
  the site.
- Change only what the scenario made: an update, a status and an assignee go on a case of `Given there is a case "…"`
  or one the scenario created, which goes after it. The sample cases are read only.
- Name test content "Webship test …": the Workspace's `cmd-tools-suitecrm-cli.sh <site> --tidy` (or the build script's
  `TIDY_ONLY=1`) removes it for good, with its updates.

## What SuiteCRM does that a suite meets

- **A user whose role only reads cases may still post an update.** The role "Case viewer" reads Support's cases without
  editing them (no Edit); SuiteCRM still lets it post an update on a case's thread. The pack asserts what SuiteCRM does:
  the viewer may not change the case, and its update shows.
- **New records inherit security groups.** As shipped, a new record takes the groups of its maker, its assignee and its
  account. The suite's account, Webship Customer, is in both groups, so a test case is seen by both; the scenarios
  about a group read the sample cases, each in one group only.
- **Failed logins are throttled.** SuiteCRM refuses a login after 5 failed logins of a user name from one address in 30
  minutes, as shipped (`LOGIN_THROTTLING_MAX_ATTEMPTS`, `LOGIN_THROTTLING_IP_LOGIN_MAX_ATTEMPTS`,
  `LOGIN_THROTTLING_INTERVAL` in its `.env`). The count is kept in SuiteCRM's `cache.rate_limiter` pool, in memory and
  in files, so it outlives a restart of the site: it ends when the 30 minutes pass. The suite has one failed login, for a
  user name no one has, so more than 5 runs in 30 minutes against one site trip it.
- **The list's Filter remembers its last search**, and its Clear resets the form a moment after it is pressed: the
  search step types over the Subject box and waits for the list's own request with the words.
- **A deleted case keeps its updates.** A case deleted through the API (as the suite removes its cases) leaves its
  updates with their case emptied; `--tidy` (and `TIDY_ONLY=1`) removes those the default users wrote, and only those.
- **The case list keeps its last filter for the user, on the site.** A search a scenario left there would show the next
  person to log in as that user a filtered (or empty) list. After a scenario that searched, the pack clears the filter
  again as that user (the Filter's Clear, then Search); `--tidy` (and `TIDY_ONLY=1`) resets the default users' saved
  filter too, and `npm run test:lists-left`, which CI runs after each run, checks every user's list shows its sample
  cases unfiltered.
- **A new user meets a setup wizard first** unless its preferences say otherwise: the build sets them as SuiteCRM's own
  user form does.

## Users and roles

The accounts this suite signs in as, each with a real role of SuiteCRM (the build makes them with its own tools).

| User | Role in SuiteCRM | What they can do |
| --- | --- | --- |
| `owner` | Admin user | Everything |
| `developer` | Regular user, custom role Case agent (Security Group Support) | Works Support cases |
| `sales` | Regular user, custom role Case agent (Security Group Sales) | Works Sales records |
| `viewer` | Regular user, custom read-only role | Reads cases |

Roles as SuiteCRM documents them: https://docs.suitecrm.com/admin/administration-panel/users/

## Test users

The accounts the features log in as, each with the password `dD.123123ddd`:

| Handle | User name | Name | Role | Security groups |
| --- | --- | --- | --- | --- |
| `owner` | `owner` | Owner Test | administrator | Support and Sales: the managing user |
| `developer` | `developer` | Developer Test | Case agent (reads, lists and edits its group's cases) | Support |
| `sales` | `sales` | Sales Test | Case agent | Sales |
| `viewer` | `viewer` | Viewer Test | Case viewer (reads its group's cases, edits none, may post an update) | Support |

## The test site

`.github/scripts/build-ddev-site.sh` builds it; `COUNTS_ONLY=1` makes it print what the site holds (accounts, API
clients, cases, open cases, roles, security groups, updates, users), which CI compares before and after each run, and
`TIDY_ONLY=1` removes what a run left.

SuiteCRM's install command refuses a password typed on an input that is not a terminal, and would otherwise take it on
its command line; the build runs that same command through SuiteCRM's own console application instead, with its options
built in memory from a file only its owner reads, removed once the command has run (`site/suitecrm-install.php`). The
project gets SuiteCRM's production PHP setting (`display_errors = Off`, errors logged), and the OAuth2 keys of the API
are made for the site, readable by their owner only.

The security groups: Support and Sales. The account Webship Customer, in both. The sample cases:

- "The login page does not keep the user name": Support, Assigned to the developer, with the developer's update and the
  owner's internal update;
- "Exported reports have no date": Support, New, nobody assigned;
- "Attachments larger than 2 MB fail": Support, Closed, the developer's, with an update;
- "The upload error page has no way back": Support, Pending Input, the owner's;
- "The release checklist of the site": Sales, Assigned to the sales user.

The build makes them with SuiteCRM's own legacy application, in the web container (`site/suitecrm-site.php`); the
features read them and never change them.

## The assertions that must fail

`tests/must-fail/` holds scenarios that assert something that is not true on the test site; `npm run test:must-fail`
runs them and checks that each fails at its last step with the message its description announces, and a hint, and that
no failure holds a Bearer token. A step that cannot fail proves nothing.

`npm run test:no-token` checks that a failed API request never shows the managing user's token: it runs a step against
a stand-in site on the machine that hands out a token and then drops the API request, and reads the failure, the run's
output, the JSON report and the HTML report for it. (Playwright's error of such a request carries its call log, with the
request's headers; the pack rethrows its first line only.)

## Logo

The logo is SuiteCRM's own, as its pages show it (`public/dist/themes/suite8/images/suitecrm_logo.png` of SuiteCRM's
release). It names the platform the pack tests.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT (see `LICENSE`). SuiteCRM itself is AGPL-3.0: the pack carries none of its code (the build fetches its release).
