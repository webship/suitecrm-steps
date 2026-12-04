#!/usr/bin/env node
'use strict';

// A failed API request must never print the managing user's token. Playwright's error of a request that gets no answer
// carries its call log, with the request's headers ("Authorization: Bearer …"); the pack rethrows the first line only.
//
// This starts a stand-in site on this machine that hands out a token and then drops the connection of every API
// request, runs tests/no-token/api.feature against it (a step that asks the API), and checks that the step failed
// saying what did not answer, and that neither the run's output, its JSON report, its HTML report nor the failure's
// message holds the token or a "Bearer" header.
//
// Usage: node tests/check-no-token.js   (no site needed)

const { spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const TOKEN = `no-token-check.${require('crypto').randomBytes(12).toString('hex')}.signature`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suitecrm-no-token-'));
const client = path.join(dir, 'client.json');
fs.writeFileSync(client, JSON.stringify({ clientId: 'stand-in', clientSecret: 'stand-in-secret' }), { mode: 0o600 });

const server = http.createServer((req, res) => {
  if (req.url === '/legacy/Api/access_token') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ token_type: 'Bearer', expires_in: 3600, access_token: TOKEN }));
    return;
  }
  // The API request: the connection dropped, as a site that goes down does.
  req.socket.destroy();
});

server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`;
  const name = 'no-token';
  const json = path.join(root, 'tests', 'reports', `${name}.json`);
  fs.rmSync(json, { force: true });
  const before = new Set(fs.existsSync(path.join(root, 'tests', 'reports')) ? fs.readdirSync(path.join(root, 'tests', 'reports')) : []);
  const child = require('child_process').spawn('npx', ['cucumber-js', '--config', 'cucumber.js'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, LAUNCH_URL: url, SUITECRM_MANAGER_CLIENT: client, FEATURES: 'tests/no-token/api.feature', CUCUMBER_TAGS: '@no-token', REPORT_NAME: name, WEBSHIP_SCREENSHOT_ON_FAILED: 'false', FORCE_COLOR: '0' },
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  child.on('close', () => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
    const problems = [];
    const leaks = (text) => text.includes(TOKEN) || /Bearer\s+[A-Za-z0-9._-]{8,}/.test(text);
    if (!fs.existsSync(json)) { console.error('The run wrote no JSON report: cucumber-js did not start.'); process.exit(1); }
    const report = fs.readFileSync(json, 'utf8');
    const step = (((JSON.parse(report)[0] || {}).elements || [])[0] || { steps: [] }).steps.filter((s) => !s.hidden).pop();
    const message = String((step && step.result && step.result.error_message) || '');
    if (!step || step.result.status !== 'failed') problems.push(`the step did not fail (${step ? step.result.status : 'no step'})`);
    if (!/The site's API did not answer GET module\/Cases/.test(message)) problems.push(`the failure does not say what did not answer: ${message.split('\n')[0]}`);
    if (leaks(message)) problems.push('the failure\'s message holds the token');
    if (leaks(output)) problems.push('the run\'s output holds the token');
    if (leaks(report)) problems.push('the JSON report holds the token');
    const html = fs.readdirSync(path.join(root, 'tests', 'reports')).filter((f) => f.endsWith('.html') && (!before.has(f) || f.includes(name) || f === 'cucumber_report.html'));
    if (!html.length) problems.push('no HTML report was written');
    for (const f of html) if (leaks(fs.readFileSync(path.join(root, 'tests', 'reports', f), 'utf8'))) problems.push(`the HTML report ${f} holds the token`);
    if (problems.length) {
      console.error(`A failed API request shows the token:\n  - ${problems.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(`A failed API request names what failed ("${message.split('\n')[0].slice(0, 90)}…"), and neither the output, the JSON report nor the HTML report (${html.join(', ')}) holds the token or a Bearer header.`);
  });
});
