import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('customer workspace preview has customer-facing navigation', async () => {
  const html = await fs.readFile(new URL('../public/customer/index.html', import.meta.url), 'utf8');
  for (const label of ['Overview', 'My agents', 'Wallets', 'Spending limits', 'Payment rules', 'Transactions', 'Security center', 'Team', 'Billing & plan', 'Settings']) {
    assert.ok(html.includes(label), `missing customer section: ${label}`);
  }
});

test('customer preview labels illustrative data and local enforcement boundary', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /illustrative sample content/i);
  assert.match(app, /Enforcement stays local/i);
  assert.match(app, /Guard status unknown/i);
});

test('server serves customer workspace assets without changing existing root routes', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  for (const route of ['/customer/', '/customer/index.html', '/customer/app.js', '/customer/style.css']) {
    assert.ok(server.includes(route), `missing static route: ${route}`);
  }
  assert.match(server, /'\/':'index.html'/);
});


test('My agents view loads organization-scoped live agents from the authenticated API', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(app, /fetch\('\/api\/agents'/);
  assert.match(app, /credentials:'same-origin',cache:'no-store'/);
  assert.match(app, /async function loadAgents\(\)/);
  assert.ok(app.includes('escapeAuthText(a.name'), 'agent names must be escaped before rendering');
  assert.match(server, /if\(method==='GET' && p==='\/api\/agents'\)/);
  assert.match(server, /WHERE a\.org_id=ANY\(\$1::uuid\[\]\)/);
});

 
test('customer app JavaScript parses and auth bootstrap is defined exactly once', async () => {
  const { spawnSync } = await import('node:child_process');
  const appPath = new URL('../public/customer/app.js', import.meta.url);
  const check = spawnSync(process.execPath, ['--check', appPath.pathname], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr || check.stdout);
  const app = await fs.readFile(appPath, 'utf8');
  assert.equal(app.split('bootCustomerAuth();').length - 1, 1);
  assert.equal(app.split('async function loadAgents()').length - 1, 1);
});
