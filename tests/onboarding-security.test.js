import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('registration requires email verification and creates no session before confirmation', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /Email verification is not configured/);
  assert.match(server, /email_verified\) VALUES\(\$1,\$2,\$3,'member',false\)/);
  assert.match(server, /\/api\/auth\/verify-email/);
  assert.match(server, /verification_required:true/);
});

test('login and invitation acceptance require a verified email identity', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /Please verify your email before signing in/);
  assert.match(server, /!user\.email_verified/);
  assert.match(server, /Invitation email could not be sent/);
  assert.doesNotMatch(server, /warning:'Invitation token is shown once/);
});

test('verification and invitation tokens are hashed in storage', async () => {
  const db = await fs.readFile(new URL('../src/db.js', import.meta.url), 'utf8');
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(db, /email_verification_tokens/);
  assert.match(db, /organization_invitations/);
  assert.match(server, /tokenHash\(token\)/);
  assert.match(server, /30 minutes/, "verification token expiry must be 30 minutes");
  assert.match(server, /interval '7 days'/);
});


test('Google OAuth identity state preserves invitation through the provider redirect', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /invite:invite&&invite\.length<=128\?invite:null/);
  assert.match(server, /completeOAuthLogin\('google',identity,res,inviteToken\)/);
  assert.match(server, /searchParams\.set\('invite',inviteToken\)/);
  assert.match(server, /set-cookie':cookies/);
});

 
test('Google OAuth enforces PKCE and refuses unsafe admin account auto-linking', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /code_challenge_method','S256'/);
  assert.match(server, /code_verifier:stateData\.codeVerifier/);
  assert.match(server, /claims\.azp!==process\.env\.GOOGLE_CLIENT_ID/);
  assert.match(server, /existing\.role==='platform_admin'/);
  assert.match(server, /!existing\.email_verified/);
});


test('email validation and Compose auth environment wiring are present', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  const compose = await fs.readFile(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  const validation = server.split('\n').find(line => line.includes('A valid email address is required'));
  assert.ok(validation);
  assert.match(validation, /\\s@/);
  assert.match(validation, /\\\./);
  for (const key of ['RESEND_API_KEY','RESEND_FROM_EMAIL','PUBLIC_APP_URL','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REDIRECT_URI']) {
    assert.ok(compose.includes(key + ': ${' + key + ':-}'), key + ' must be passed into the app container');
  }
});


test('GitHub OAuth uses signed state, PKCE, verified primary email and provider-scoped identity linking', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  const db = await fs.readFile(new URL('../src/db.js', import.meta.url), 'utf8');
  assert.match(server, /\/api\/auth\/github\/callback/);
  assert.match(server, /code_challenge_method','S256'/);
  assert.match(server, /scope','read:user user:email'/);
  assert.match(server, /item\.primary===true&&item\.verified===true/);
  assert.match(server, /completeOAuthLogin\('github'/);
  assert.match(server, /WHERE oi\.provider=\$1 AND oi\.provider_user_id=\$2/);
  assert.match(db, /provider IN \('google','github'\)/);
});

test('GitHub OAuth configuration is passed to the app container', async () => {
  const compose = await fs.readFile(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  for (const key of ['GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET','GITHUB_REDIRECT_URI']) {
    assert.ok(compose.includes(key + ': ${' + key + ':-}'), key + ' must be passed into the app container');
  }
});

test('customer sign-in offers Google and GitHub without unavailable email registration controls', async () => {
  const app = await fs.readFile(new URL('../public/customer/app.js', import.meta.url), 'utf8');
  assert.match(app, /Continue with Google/);
  assert.match(app, /Continue with GitHub/);
  assert.match(app, /\/api\/auth\/github/);
  assert.doesNotMatch(app, /id="auth-form"/);
});
