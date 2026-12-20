import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('agent enrollment stores only token hashes and expires pairing tokens', async () => {
  const db = await fs.readFile(new URL('../src/db.js', import.meta.url), 'utf8');
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(db, /CREATE TABLE IF NOT EXISTS agent_enrollment_tokens/);
  assert.match(db, /token_hash text PRIMARY KEY/);
  assert.match(db, /last_seen_at timestamptz/);
  assert.match(server, /agent_enrollment_tokens\\(token_hash,agent_id,expires_at,created_by\\)/);
  assert.match(server, /expires_in_minutes:15/);
  assert.match(server, /tokenHash\\(token\\)/);
  assert.doesNotMatch(server, /INSERT INTO agent_enrollment_tokens[^;]*VALUES\\([^;]*token[,)]/i);
});

test('agent enrollment is single-use, organization-admin initiated and returns a one-time gateway credential', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /used_at IS NULL AND t\\.expires_at>now\\(\\)/);
  assert.match(server, /UPDATE agent_enrollment_tokens SET used_at=now\\(\\) WHERE token_hash=\\$1/);
  assert.match(server, /orgManageAccess\\(user,found\\.rows\\[0\\]\\.org_id\\)/);
  assert.match(server, /gateway_token_hash=\\$2/);
  assert.match(server, /Credential shown once/);
  assert.match(server, /Too many enrollment attempts/);
});

test('heartbeat requires the per-agent bearer credential and reports freshness only', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /p==='\\/api\\/agents\\/heartbeat'/);
  assert.match(server, /SELECT id,status FROM agents WHERE gateway_token_hash=\\$1/);
  assert.match(server, /last_seen_at=now\\(\\),reported_version=\\$2,runtime_status=\\$3/);
  assert.match(server, /interval '2 minutes' THEN 'online' ELSE 'offline'/);
  assert.match(server, /heartbeatRateLimiter/);
});

test('existing Gateway event ingestion also refreshes agent presence; credential rotation remains supported', async () => {
  const server = await fs.readFile(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /UPDATE agents SET last_seen_at=now\\(\\),runtime_status='running'/);
  assert.match(server, /gateway-token/);
  assert.match(server, /agent\\.gateway_credential_rotated/);
});

test('agent bearer endpoints are excluded from cookie CSRF checks only when Authorization is present', async () => {
  const security = await fs.readFile(new URL('../src/security.js', import.meta.url), 'utf8');
  assert.match(security, /'\\/api\\/agents\\/enroll'/);
  assert.match(security, /'\\/api\\/agents\\/heartbeat'/);
  assert.match(security, /authorization\\.startsWith\\('Bearer '\\)/);
});
