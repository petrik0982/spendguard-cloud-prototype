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
  assert.match(app, /href="\/api\/auth\/google"/);
  assert.match(app, /verified Google email/i);
  assert.match(server, /\/api\/auth\/google\/callback/);
  assert.match(server, /openid email profile/);
});

 
test('Google sign-in preserves organization invitation tokens across OAuth', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /googleHref=invite&&inviteToken\?/);
  assert.match(app, /api\/auth\/google\?invite=/);
});
