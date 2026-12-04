<?php
// The builder's own work on a SuiteCRM site of the Webship Workspace, run in the web container with SuiteCRM's own
// application (its legacy core in public/legacy: its beans, its password hashing, its security groups and roles). What
// it needs comes on its input as JSON; passwords never go on a command line.
//
//   php suitecrm-site.php <verb> <SuiteCRM's folder> < input.json
//
// Verbs: accounts (security groups, roles and users), cancel (users kept from logging in), sample (an account and the
// sample cases with their updates), counts, list, tidy (what a test run left), api-client (the OAuth2 client of a
// dashboard connection: client credentials, assigned to the person, its id and secret written to a file only its
// owner reads, never printed), api-client-remove (that client deleted, with its tokens).
//
// The tracker does not use this script: it works through SuiteCRM's REST API (V8), as the person's OAuth2 client.

if (PHP_SAPI !== 'cli') { exit(1); }
$verb = $argv[1] ?? '';
$root = rtrim($argv[2] ?? '', '/');
if (!is_file("$root/public/legacy/include/entryPoint.php")) { site_fail("no SuiteCRM in $root"); }
$raw = stream_get_contents(STDIN);
$in = strlen(trim((string) $raw)) ? json_decode($raw, true) : array();
if (!is_array($in)) { site_fail('the input is not JSON'); }

chdir("$root/public/legacy");
if (!defined('sugarEntry')) { define('sugarEntry', true); }
require_once 'include/entryPoint.php';
global $current_user, $db;
$current_user = BeanFactory::newBean('Users');
$current_user->getSystemUser();

const SITE_TEST_PREFIX = 'Webship test';
// The default users (cmd-tools-suitecrm-cli.sh --add-users): the accounts a test suite logs in as.
const DEFAULT_USERS = array('owner', 'developer', 'sales', 'viewer');
const CLIENT_PREFIX = 'Webship Workspace dashboard: ';
// The managing user's client of a site's test suite (its test content through the API), apart from the dashboard's.
const TEST_CLIENT_PREFIX = 'Webship Workspace tests: ';
// SuiteCRM's ACL levels (modules/ACLActions/actiondefs.php).
const LEVELS = array('all' => 90, 'enabled' => 89, 'group' => 80, 'owner' => 75, 'none' => -99, 'disabled' => -98);

function site_fail($message) { fwrite(STDOUT, "Error: $message\n"); exit(1); }
function say($line) { fwrite(STDOUT, $line . "\n"); }
function out($data) { fwrite(STDOUT, json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n"); }
function q($s) { global $db; return $db->quote((string) $s); }

/** The id of the one row of a table where a column is a value (not deleted), or ''. */
function id_where($table, $column, $value) {
  global $db;
  $row = $db->fetchByAssoc($db->query("SELECT id FROM $table WHERE $column = '" . q($value) . "' AND deleted = 0 LIMIT 1"));
  return $row ? $row['id'] : '';
}

function user_named($userName) {
  $id = id_where('users', 'user_name', $userName);
  if (!$id) { site_fail("no user $userName"); }
  return BeanFactory::getBean('Users', $id);
}

/** A record put in a security group, as SuiteCRM's own SecurityGroup does it. */
function add_group_to_record($module, $recordId, $groupId) {
  static $sg = null;
  if ($sg === null) { $sg = BeanFactory::newBean('SecurityGroups'); }
  $sg->addGroupToRecord($module, $recordId, $groupId);
}

function group_named($name) {
  $id = id_where('securitygroups', 'name', $name);
  if (!$id) { $g = BeanFactory::newBean('SecurityGroups'); $g->name = $name; $g->save(); say("Security group $name made"); return $g; }
  return BeanFactory::getBean('SecurityGroups', $id);
}

/** A role, its levels on the modules of the input set each time (access, view, list, edit, delete, import, export, massupdate). */
function role($name, array $modules) {
  global $db;
  $id = id_where('acl_roles', 'name', $name);
  $role = $id ? BeanFactory::getBean('ACLRoles', $id) : BeanFactory::newBean('ACLRoles');
  $role->name = $name;
  $role->description = 'Made by the Webship Workspace SuiteCRM builder.';
  $role->save();
  foreach ($modules as $module => $actions) {
    foreach ($actions as $action => $level) {
      $row = $db->fetchByAssoc($db->query("SELECT id FROM acl_actions WHERE category = '" . q($module) . "' AND acltype = 'module' AND name = '" . q($action) . "' AND deleted = 0 LIMIT 1"));
      if (!$row) { site_fail("SuiteCRM has no action $action for $module"); }
      if (!isset(LEVELS[$level])) { site_fail("not a level: $level"); }
      $role->setAction($role->id, $row['id'], LEVELS[$level]);
    }
  }
  say("Role $name: " . implode(', ', array_keys($modules)));
  return $role;
}

// --------------------------------------------------------------------------------------------------------------------

/** The security groups, the roles and the users of the input, back to their values. */
function accounts($in) {
  global $db;
  $groups = array();
  foreach ($in['groups'] ?? array() as $name) { $groups[$name] = group_named($name); }
  $roles = array();
  foreach ($in['roles'] ?? array() as $name => $modules) { $roles[$name] = role($name, $modules); }
  foreach ($in['users'] ?? array() as $a) {
    $id = id_where('users', 'user_name', $a['userName']);
    $u = $id ? BeanFactory::getBean('Users', $id) : BeanFactory::newBean('Users');
    $u->user_name = $a['userName'];
    $u->first_name = $a['first'] ?? '';
    $u->last_name = $a['last'] ?? '';
    $u->status = 'Active';
    $u->employee_status = 'Active';
    $u->is_admin = ($a['type'] ?? 'regular') === 'admin' ? 1 : 0;
    $u->email1 = $a['email'] ?? '';
    // What SuiteCRM's own user form sends: anything but "on" records that the user's time zone is set, so its first
    // login does not stop at the setup wizard.
    $_POST['ut'] = 'off';
    $u->save();
    // A password is set only when it differs: setting it again ends the user's sessions.
    if (!empty($a['password']) && !User::checkPassword($a['password'], (string) $u->user_hash)) {
      $u->setNewPassword($a['password']);
    }
    // Its security groups and roles, exactly those of the input.
    $db->query("UPDATE securitygroups_users SET deleted = 1 WHERE user_id = '" . q($u->id) . "'");
    foreach ($a['groups'] ?? array() as $g) {
      $group = $groups[$g] ?? group_named($g);
      $group->load_relationship('users');
      $group->users->add($u->id);
    }
    $db->query("UPDATE acl_roles_users SET deleted = 1 WHERE user_id = '" . q($u->id) . "'");
    foreach ($a['roles'] ?? array() as $r) {
      if (!isset($roles[$r])) { site_fail("no role $r in the input"); }
      $roles[$r]->load_relationship('users');
      $roles[$r]->users->add($u->id);
    }
    say(sprintf('User %s (%s): %s %s; security groups %s; roles %s', $u->user_name, $u->is_admin ? 'admin' : 'regular', $u->first_name, $u->last_name,
      implode(', ', $a['groups'] ?? array()) ?: 'none', implode(', ', $a['roles'] ?? array()) ?: 'none'));
  }
}

/** Keep the users of the input from logging in. */
function cancel($in) {
  foreach ($in['users'] ?? array() as $userName) {
    $id = id_where('users', 'user_name', $userName);
    if (!$id) { say("No user $userName"); continue; }
    $u = BeanFactory::getBean('Users', $id);
    $u->status = 'Inactive';
    $u->save();
    say("User $userName can no longer log in");
  }
}

/** An update on a case's thread, by a user. */
function update($case, $user, $text, $internal = false) {
  $up = BeanFactory::newBean('AOP_Case_Updates');
  $up->name = mb_substr($text, 0, 50);
  $up->description = $text;
  $up->case_id = $case->id;
  $up->assigned_user_id = $user->id;
  $up->internal = $internal ? 1 : 0;
  $up->save();
  return $up;
}

/** The sample cases, when they are not there: an account, cases in the security groups with an assignee, updates and statuses. */
function sample($in) {
  foreach ($in['accounts'] ?? array() as $a) {
    $id = id_where('accounts', 'name', $a['name']);
    if (!$id) {
      $acc = BeanFactory::newBean('Accounts');
      $acc->name = $a['name'];
      $acc->assigned_user_id = '1';
      $acc->save();
      $id = $acc->id;
      say("Account {$a['name']}");
    }
    // Its security groups, there or not before.
    foreach ($a['groups'] ?? array() as $g) {
      $gid = group_named($g)->id;
      if (!count_of("SELECT COUNT(*) c FROM securitygroups_records WHERE module = 'Accounts' AND record_id = '" . q($id) . "' AND securitygroup_id = '" . q($gid) . "' AND deleted = 0")) {
        add_group_to_record('Accounts', $id, $gid);
      }
    }
  }
  foreach ($in['cases'] ?? array() as $c) {
    if (id_where('cases', 'name', $c['name'])) { say("Case '{$c['name']}' is there."); continue; }
    $case = BeanFactory::newBean('Cases');
    $case->name = $c['name'];
    $case->description = $c['description'] ?? '';
    $case->status = $c['status'] ?? 'Open_New';
    $case->state = strpos($case->status, 'Closed') === 0 ? 'Closed' : 'Open';
    $case->priority = $c['priority'] ?? 'P2';
    $case->type = $c['type'] ?? 'User';
    if (!empty($c['account'])) { $case->account_id = id_where('accounts', 'name', $c['account']); }
    $case->assigned_user_id = !empty($c['assignee']) ? user_named($c['assignee'])->id : '';
    $case->save();
    // Exactly the security groups of the input.
    $GLOBALS['db']->query("UPDATE securitygroups_records SET deleted = 1 WHERE module = 'Cases' AND record_id = '" . q($case->id) . "'");
    foreach ($c['groups'] ?? array() as $g) { add_group_to_record('Cases', $case->id, group_named($g)->id); }
    foreach ($c['updates'] ?? array() as $u) { update($case, user_named($u['by']), $u['text'], !empty($u['internal'])); }
    $number = count_of("SELECT case_number c FROM cases WHERE id = '" . q($case->id) . "'");
    say(sprintf("Case #%s (%s, %s%s): %s", $number, $case->status, implode(', ', $c['groups'] ?? array()), !empty($c['assignee']) ? ', ' . $c['assignee'] : '', $case->name));
  }
}

/**
 * A user's global preferences, straight from their stored row (SuiteCRM keeps another user's preferences apart from
 * the session's, and its setPreference() would save only what the session holds: never used here for another user).
 */
function global_preferences_of($userId) {
  global $db;
  $r = $db->query("SELECT id, contents FROM user_preferences WHERE assigned_user_id = " . $db->quoted($userId) . " AND category = 'global' AND deleted = 0");
  $row = $db->fetchByAssoc($r);
  if (!$row) { return array(null, null); }
  $contents = unserialize(base64_decode($row['contents']), array('allowed_classes' => false));
  return array($row['id'], is_array($contents) ? $contents : null);
}

/** A stored preferences row's contents, as stored (for the copy before an edit). */
function stored_preferences_row($rowId) {
  global $db;
  $row = $db->fetchByAssoc($db->query("SELECT contents FROM user_preferences WHERE id = " . $db->quoted($rowId)));
  return $row ? $row['contents'] : null;
}

/** The names of the default users' global preferences, sorted (read only): CI compares them around a tidy. */
function preference_keys($in) {
  $keys = array();
  foreach (DEFAULT_USERS as $name) {
    $u = BeanFactory::newBean('Users');
    if (!$u->retrieve_by_string_fields(array('user_name' => $name))) { continue; }
    [, $prefs] = global_preferences_of($u->id);
    $names = array_keys((array) $prefs);
    sort($names);
    $keys[$name] = $names;
  }
  out($keys);
}

/**
 * Does a user's saved Cases list filter hold a value? SuiteCRM 8 keeps the list's last filter for the user, in the
 * "ui" entry of the user's global preferences (cases-listview-current-filters): a search left there shows the next
 * person a filtered list.
 */
function list_filter_of(array $prefs) {
  $ui = json_decode((string) ($prefs['ui'] ?? ''), true);
  if (!is_array($ui) || empty($ui['cases-listview-current-filters'])) { return array($ui, false); }
  $set = false;
  foreach ((array) $ui['cases-listview-current-filters'] as $filter) {
    foreach ((array) ($filter['criteria']['filters'] ?? array()) as $field) {
      foreach ((array) ($field['values'] ?? array()) as $value) { if ($value !== '' && $value !== null && $value !== array()) { $set = true; } }
    }
  }
  return array($ui, $set);
}

/** The default users whose saved Cases list filter holds a value: their preferences row, its contents and their "ui". */
function filtered_default_users() {
  $users = array();
  foreach (DEFAULT_USERS as $name) {
    $u = BeanFactory::newBean('Users');
    if (!$u->retrieve_by_string_fields(array('user_name' => $name))) { continue; }
    [$rowId, $prefs] = global_preferences_of($u->id);
    if (!$rowId || !$prefs) { continue; }
    [$ui, $set] = list_filter_of($prefs);
    if ($set) { $users[] = array($rowId, $prefs, $ui); }
  }
  return $users;
}

function count_of($sql) {
  global $db;
  $row = $db->fetchByAssoc($db->query($sql));
  return (int) ($row ? reset($row) : 0);
}

/** What the site holds, one JSON line: a test run must leave it as it found it. */
function counts($in) {
  out(array(
    'cases' => count_of("SELECT COUNT(*) c FROM cases WHERE deleted = 0"),
    'open' => count_of("SELECT COUNT(*) c FROM cases WHERE deleted = 0 AND state = 'Open'"),
    'updates' => count_of("SELECT COUNT(*) c FROM aop_case_updates WHERE deleted = 0"),
    'saved_list_filters' => count(filtered_default_users()),
    'users' => count_of("SELECT COUNT(*) c FROM users WHERE deleted = 0 AND status = 'Active' AND (is_group = 0 OR is_group IS NULL) AND (portal_only = 0 OR portal_only IS NULL)"),
    'security_groups' => count_of("SELECT COUNT(*) c FROM securitygroups WHERE deleted = 0"),
    'roles' => count_of("SELECT COUNT(*) c FROM acl_roles WHERE deleted = 0"),
    'accounts' => count_of("SELECT COUNT(*) c FROM accounts WHERE deleted = 0"),
    'api_clients' => count_of("SELECT COUNT(*) c FROM oauth2clients WHERE deleted = 0"),
  ));
}

/** The cases, one a line. */
function site_list($in) {
  global $db;
  $r = $db->query("SELECT c.case_number, c.status, c.name, u.user_name FROM cases c LEFT JOIN users u ON u.id = c.assigned_user_id WHERE c.deleted = 0 ORDER BY c.case_number");
  while ($row = $db->fetchByAssoc($r)) {
    say(sprintf('Case #%s (%s%s): %s', $row['case_number'], $row['status'], $row['user_name'] ? ', ' . $row['user_name'] : '', html_entity_decode($row['name'], ENT_QUOTES)));
  }
}

/** Remove for good the cases a test run left ("Webship test …"), their updates and their security group records with them,
 * the updates of the default users whose case is empty, and their saved Cases list filter (always says how many). */
function tidy($in) {
  global $db;
  $gone = 0;
  $r = $db->query("SELECT id, case_number, name FROM cases WHERE name LIKE '" . q(SITE_TEST_PREFIX) . "%'");
  $rows = array();
  while ($row = $db->fetchByAssoc($r)) { $rows[] = $row; }
  foreach ($rows as $row) {
    $id = q($row['id']);
    $db->query("DELETE FROM aop_case_updates WHERE case_id = '$id'");
    $db->query("DELETE FROM securitygroups_records WHERE record_id = '$id'");
    $db->query("DELETE FROM cases_cstm WHERE id_c = '$id'");
    $db->query("DELETE FROM cases WHERE id = '$id'");
    say("Removed case #{$row['case_number']}: " . html_entity_decode($row['name'], ENT_QUOTES));
    $gone++;
  }
  // A case deleted through the API (as a suite removes its cases after a scenario) keeps its updates, with their case
  // unset: SuiteCRM unlinks them. Those the default users wrote whose case is empty go too: nothing can show them.
  // Never an update of anyone else, nor one that still names a case.
  $users = "'" . implode("', '", array_map('q', DEFAULT_USERS)) . "'";
  $r = $db->query("SELECT a.id FROM aop_case_updates a JOIN users u ON u.id = a.created_by"
    . " WHERE (a.case_id IS NULL OR a.case_id = '') AND u.user_name IN ($users)");
  $orphans = array();
  while ($row = $db->fetchByAssoc($r)) { $orphans[] = q($row['id']); }
  foreach ($orphans as $id) {
    $db->query("DELETE FROM securitygroups_records WHERE record_id = '$id'");
    $db->query("DELETE FROM aop_case_updates WHERE id = '$id'");
  }
  say('Removed ' . count($orphans) . ' update(s) of the default users whose case is empty.');
  // The default users' saved Cases list filter, back to none: a test run's search left there would show the next
  // person a filtered list. Only the Cases list's, only the default users'.
  $reset = 0;
  $filtered = filtered_default_users();
  if ($filtered) {
    // A copy of the rows about to change, first (only its owner reads it; the last tidy's only), and the rows back from
    // it when an edit fails.
    $copy = array();
    foreach ($filtered as [$rowId]) { $copy[$rowId] = stored_preferences_row($rowId); }
    $dir = dirname($GLOBALS['root']) . '/.webship-suitecrm';
    $old = umask(077);
    if (!is_dir($dir) && !mkdir($dir, 0700, true)) { umask($old); site_fail("no folder for the copy of the preferences ($dir): nothing was changed"); }
    $file = "$dir/preferences-before-tidy.json";
    $written = file_put_contents($file, json_encode($copy));
    umask($old);
    if ($written === false) { site_fail("the copy of the preferences could not be written ($file): nothing was changed"); }
    chmod($file, 0600);
    foreach ($filtered as [$rowId, $prefs, $ui]) {
      // Only that entry of "ui" goes; every other preference of the user stays as it was.
      unset($ui['cases-listview-current-filters']);
      $prefs['ui'] = json_encode($ui);
      $ok = $db->query("UPDATE user_preferences SET contents = " . $db->quoted(base64_encode(serialize($prefs))) . " WHERE id = " . $db->quoted($rowId), false);
      if (!$ok) {
        foreach ($copy as $id => $contents) {
          if ($contents !== null) { $db->query("UPDATE user_preferences SET contents = " . $db->quoted($contents) . " WHERE id = " . $db->quoted($id), false); }
        }
        site_fail("a saved list filter could not be reset: the preferences are back from $file");
      }
      $reset++;
    }
  }
  say("Reset the saved Cases list filter of $reset default user(s).");
  if (!$gone && !$orphans && !$reset) { say('Nothing a test run left.'); }
}

/** The OAuth2 clients of a person's dashboard connection, by their name. */
function clients_of($userName, $prefix = CLIENT_PREFIX) {
  global $db;
  $ids = array();
  $r = $db->query("SELECT id FROM oauth2clients WHERE name = '" . q($prefix . $userName) . "' AND deleted = 0");
  while ($row = $db->fetchByAssoc($r)) { $ids[] = $row['id']; }
  return $ids;
}

/** A client deleted with the tokens it was given: what it could do stops at once. */
function remove_client($id) {
  global $db;
  $db->query("DELETE FROM oauth2tokens WHERE client = '" . q($id) . "'");
  $db->query("DELETE FROM oauth2clients WHERE id = '" . q($id) . "'");
}

/**
 * The OAuth2 client of a dashboard connection: client credentials, assigned to the person, so a token it gets acts as
 * that person, with the person's full rights. One client per person: one there already goes first, with its tokens.
 * Its id and secret go to the file the input names (only its owner reads it), never to the output; SuiteCRM keeps only
 * the secret's SHA-256.
 */
function api_client($in) {
  $person = user_named((string) ($in['person'] ?? ''));
  if ($person->status !== 'Active') { site_fail("the user {$person->user_name} cannot log in"); }
  $file = (string) ($in['file'] ?? '');
  if (!$file || !is_dir(dirname($file))) { site_fail('no file for the client'); }
  $prefix = ($in['purpose'] ?? '') === 'tests' ? TEST_CLIENT_PREFIX : CLIENT_PREFIX;
  foreach (clients_of($person->user_name, $prefix) as $old) { remove_client($old); }
  $secret = bin2hex(random_bytes(24));
  $client = BeanFactory::newBean('OAuth2Clients');
  $client->name = $prefix . $person->user_name;
  $client->allowed_grant_type = 'client_credentials';
  $client->is_confidential = 1;
  $client->assigned_user_id = $person->id;
  $client->secret = hash('sha256', $secret);
  $client->save();
  $old = umask(077);
  file_put_contents($file, json_encode(array('clientId' => $client->id, 'clientSecret' => $secret)));
  umask($old);
  chmod($file, 0600);
  out(array('ok' => true, 'client' => $client->name, 'person' => $person->user_name));
}

/** The client of a person's dashboard connection deleted, with its tokens. */
function api_client_remove($in) {
  $userName = (string) ($in['person'] ?? '');
  $ids = clients_of($userName, ($in['purpose'] ?? '') === 'tests' ? TEST_CLIENT_PREFIX : CLIENT_PREFIX);
  foreach ($ids as $id) { remove_client($id); }
  out(array('ok' => true, 'removed' => count($ids), 'person' => $userName));
}

$verbs = array('accounts' => 'accounts', 'cancel' => 'cancel', 'sample' => 'sample', 'counts' => 'counts', 'list' => 'site_list',
  'tidy' => 'tidy', 'api-client' => 'api_client', 'api-client-remove' => 'api_client_remove', 'preference-keys' => 'preference_keys');
if (!isset($verbs[$verb])) { site_fail("no verb '$verb' (" . implode(', ', array_keys($verbs)) . ')'); }
call_user_func($verbs[$verb], $in);
