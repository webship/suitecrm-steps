#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's SuiteCRM plugin builds one: SuiteCRM
# 8.10.2 from its release archive, checked against the sha256 pinned below before anything is unpacked (the built
# release: vendor/, the built front end and the legacy core in it), on a php project (Apache, PHP 8.3) and MariaDB 11.4,
# with a production PHP setting (errors logged, never printed into a page or an API answer). SuiteCRM's own install
# command does the install: site/suitecrm-install.php runs it with its answers read from a file only its owner reads,
# removed once the command has run (the command refuses a password typed on an input that is not a terminal, and would
# otherwise take it on its command line). Then the OAuth2 keys of the site's REST API (made here, readable by their
# owner only), the security groups, roles and users of the suite and the sample cases (site/suitecrm-site.php, with
# SuiteCRM's own legacy application), and the managing user's OAuth2 client, written to .suitecrm-manager-client.json
# in the pack (only its owner reads it; kept out of git).
# It is what CI runs; on a machine with Docker and DDEV it makes the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../suitecrm-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: remove for good what a run left ("Webship test …" cases, with their updates,
#                       and the default users' saved Cases list filter)
#   KEYS_ONLY=1         build nothing: print the names of the default users' preferences (CI compares them around a
#                       tidy, which may change only the saved list filter inside one of them)
#
# The site answers at https://suitecrmsteps.ddev.site, the address cucumber.js opens by default.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../suitecrm-site}"
NAME=suitecrmsteps
URL="https://${NAME}.ddev.site"
RELEASE=8.10.2
SHA256=ac4693d10ea2d6cd20b3256098781d134599d88878fb24e8dc127038d624f5a8
FILES=workspace-suitecrm
CODE=suitecrm
# The suite's default test password (the one cucumber.js gives its users): it reaches the scripts in their environment,
# never on a command line.
export SUITECRM_SUITE_PASSWORD='dD.123123ddd'

# The site script, with SuiteCRM's own legacy application in the web container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec "cd /var/www/html/${CODE} && php /var/www/html/${FILES}/suitecrm-site.php $1 /var/www/html/${CODE}" )
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  echo '{}' | site counts | tr -d '\r' | grep '^{' | python3 -c 'import json, sys; [print("%s: %s" % kv) for kv in sorted(json.load(sys.stdin).items())]'
  exit 0
fi
if [ "${KEYS_ONLY:-}" = 1 ] ; then
  echo '{}' | site preference-keys | tr -d '\r' | grep '^{'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  echo '{}' | site tidy | tr -d '\r'
  exit "${PIPESTATUS[1]}"
fi

mkdir -p "${SITE_DIR}/${FILES}" "${SITE_DIR}/.ddev/php"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

if [ ! -f "${CODE}/VERSION" ] ; then
  echo "Fetching SuiteCRM ${RELEASE} (its release archive, sha256 ${SHA256:0:12}…)."
  for i in 1 2 3 4 5 ; do
    curl -sfL --connect-timeout 30 --speed-limit 1000 --speed-time 60 -o "SuiteCRM-${RELEASE}.zip" "https://github.com/salesagility/SuiteCRM-Core/releases/download/v${RELEASE}/SuiteCRM-${RELEASE}.zip" && break
    [ "${i}" = 5 ] && exit 1
    sleep 5
  done
  echo "${SHA256}  SuiteCRM-${RELEASE}.zip" | sha256sum -c --quiet
  # The archive has no top folder: SuiteCRM's files are at its root.
  python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "SuiteCRM-${RELEASE}.zip" "${CODE}"
  rm -f "SuiteCRM-${RELEASE}.zip"
fi

ddev config --project-type=php --project-name="${NAME}" --docroot="${CODE}/public" --php-version=8.3 --webserver-type=apache-fpm --database=mariadb:11.4 < /dev/null
cat > .ddev/php/suitecrm.ini <<'INIEOF'
; SuiteCRM in production, as it expects: errors logged, never printed into a page or an API answer.
display_errors = Off
display_startup_errors = Off
log_errors = On
error_reporting = E_ALL & ~E_DEPRECATED & ~E_STRICT
INIEOF
cp "${PACK}/site/suitecrm-site.php" "${PACK}/site/suitecrm-install.php" "${FILES}/"

echo "Starting the project."
ddev start -y < /dev/null

if ! grep -q "'installer_locked' => true" "${CODE}/public/legacy/config.php" 2>/dev/null ; then
  echo "Installing SuiteCRM with its own install command."
  answers="${FILES}/answers.json"
  trap 'rm -f "${SITE_DIR}/${answers}"' EXIT
  ( umask 077 && SUITECRM_URL="${URL}" python3 - > "${answers}" <<'PYEOF'
import json, os
print(json.dumps({"db_username": "db", "db_password": "db", "db_host": "db", "db_port": "3306", "db_name": "db",
  "site_username": "webmaster", "site_password": os.environ["SUITECRM_SUITE_PASSWORD"], "site_host": os.environ["SUITECRM_URL"],
  "demoData": "no", "sys_check_option": "true"}))
PYEOF
  )
  ddev exec "php /var/www/html/${FILES}/suitecrm-install.php /var/www/html/${CODE} /var/www/html/${answers}" < /dev/null > "${FILES}/install.log" 2>&1 \
    || { rm -f "${answers}" ; tail -n 20 "${FILES}/install.log" ; exit 1 ; }
  rm -f "${answers}"
  grep -q "'installer_locked' => true" "${CODE}/public/legacy/config.php" || { tail -n 20 "${FILES}/install.log" ; exit 1 ; }
fi

# The OAuth2 keys of the site's REST API (V8): made per site, readable by their owner only.
keys="/var/www/html/${CODE}/public/legacy/Api/V8/OAuth2"
ddev exec "cd ${keys} && [ -f private.key ] || { umask 077 && openssl genrsa -out private.key 2048 2>/dev/null && openssl rsa -in private.key -pubout -out public.key 2>/dev/null && chmod 600 private.key public.key ; }" < /dev/null

# The security groups, roles and users of the suite (site/accounts.json, each user given the suite's password), the
# sample cases.
python3 - "${PACK}/site/accounts.json" <<'PYEOF' | site accounts > /dev/null
import json, os, sys
d = json.load(open(sys.argv[1]))
for u in d["users"]:
    u["password"] = os.environ["SUITECRM_SUITE_PASSWORD"]
print(json.dumps(d))
PYEOF
site sample < "${PACK}/site/sample.json"

# The managing user's OAuth2 client (the owner's, for the tests): its id and secret into a file only its owner reads.
rm -f "${FILES}/manager-client.json"
echo "{\"person\": \"owner\", \"purpose\": \"tests\", \"file\": \"/var/www/html/${FILES}/manager-client.json\"}" | site api-client | tr -d '\r' | grep -q '^{"ok":true'
( umask 077 && cp "${FILES}/manager-client.json" "${PACK}/.suitecrm-manager-client.json" )
chmod 600 "${PACK}/.suitecrm-manager-client.json"
rm -f "${FILES}/manager-client.json"
echo '{}' | site list

echo "The site: ${URL}"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=${URL}" >> "${GITHUB_ENV}"
exit 0
