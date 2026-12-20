import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('customer portal exposes email sign-in and registration', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /\/api\/auth\/login/);
  assert.match(app, /\/api\/auth\/register/);
  assert.match(app, /\/api\/auth\/verify-email/);
  assert.match(app, /\/api\/invitations\/accept/);
  assert.match(app, /data-auth-mode="register"/);
  assert.match(app, /autocomplete="email"/);
});

test('customer portal keeps invitation acceptance tied to authenticated session', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /credentials:'same-origin'/);
  assert.match(app, /finishAuthentication\(\)/);
  assert.match(app, /new URLSearchParams\(location.search\)/);
  assert.match(app, /invited email address/i);
});

test('customer portal clearly labels the authenticated workspace data as preview', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /illustrative sample content/i);
  assert.match(app, /verified Google email/i);
});


test('customer portal exposes Google sign-in and communicates account linking', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(app, /googleHref/);
  assert.match(app, /verified Google email/i);
  assert.match(server, /\/api\/auth\/google\/callback/);
  assert.match(server, /openid email profile/);
});

 
test('Google sign-in preserves organization invitation tokens across OAuth', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /googleHref=invite&&inviteToken\?/);
  assert.match(app, /api\/auth\/google\?invite=/);
});

test('customer route without trailing slash redirects to the canonical portal path', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /p==='\/customer'.*location':'\/customer\//);
});

test('customer portal starts in an authentication loading state and handles session lookup failures', async () => {
  const html = await fs.readFile(new URL('../public/customer/index.html', import.meta.url), 'utf8');
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(html, /Loading your workspace/);
  assert.match(html, /JavaScript is required to sign in/);
  assert.match(app, /Could not reach the SpendGuard authentication service/);
  assert.match(app, /authScreen\('You have been signed out\.'/);
});

test('customer portal hides demo dashboard chrome until authentication succeeds', async () => {
  const css = await fs.readFile(new URL('../public/customer/style.css', import.meta.url), 'utf8');
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(css, /body:not\(\.authenticated\) \.sidebar[^}]*display:none/);
  assert.match(css, /body:not\(\.authenticated\) \.topbar[^}]*display:none/);
  assert.match(css, /body:not\(\.authenticated\) footer[^}]*display:none/);
  assert.match(app, /document\.body\.classList\.add\('authenticated'\)/);
});
