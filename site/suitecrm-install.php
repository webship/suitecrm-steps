<?php
// SuiteCRM's own installer (its console command suitecrm:app:install), run in the web container with the answers read
// from a file instead of the command line: the file holds the passwords (the database's and the administrator's), so
// they never go into a process's arguments, and only its owner can read it. SuiteCRM's command asks for a value it is
// not given, and its password questions refuse an input that is not a terminal; so this script boots SuiteCRM's own
// console application, as its bin/console does, and runs the command with its options built in memory. The builder
// removes the file once the command has run.
//
//   php suitecrm-install.php <SuiteCRM's folder> <answers file>
//
// The answers file is JSON with the command's own options: db_username, db_password, db_host, db_port, db_name,
// site_username, site_password, site_host, demoData, sys_check_option. It prints what the command prints, and exits
// with its status.

if (PHP_SAPI !== 'cli') { exit(1); }
if (count($argv) !== 3) { fwrite(STDOUT, "Error: php suitecrm-install.php <SuiteCRM's folder> <answers file>\n"); exit(1); }
[, $root, $file] = $argv;
$root = rtrim($root, '/');
if (!is_file("$root/bin/console") || !is_file("$root/vendor/autoload.php")) { fwrite(STDOUT, "Error: no SuiteCRM in $root\n"); exit(1); }
$answers = json_decode((string) @file_get_contents($file), true);
if (!is_array($answers)) { fwrite(STDOUT, "Error: the answers file cannot be read\n"); exit(1); }

$known = ['db_username', 'db_password', 'db_host', 'db_port', 'db_name', 'site_username', 'site_password', 'site_host', 'demoData', 'sys_check_option'];
$options = ['command' => 'suitecrm:app:install'];
foreach ($known as $key) {
  if (array_key_exists($key, $answers)) { $options['--' . $key] = (string) $answers[$key]; }
}
unset($answers);

chdir($root);
set_time_limit(0);
require "$root/vendor/autoload.php";
require "$root/config/bootstrap.php";

use App\Kernel;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\ConsoleOutput;

$kernel = new Kernel($_SERVER['APP_ENV'] ?? 'prod', (bool) ($_SERVER['APP_DEBUG'] ?? false));
$application = new Application($kernel);
$application->setAutoExit(false);
$input = new ArrayInput($options);
// Nothing is asked: every value comes from the file.
$input->setInteractive(false);
$status = $application->run($input, new ConsoleOutput());
unset($options, $input);
exit($status);
