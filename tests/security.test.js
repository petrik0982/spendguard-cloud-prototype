import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLoginRateLimiter,
  isCrossOriginMutation,
  loginRateLimitKey
} from '../src/security.js';

test('same-origin browser mutations are accepted', () => {
  assert.equal(isCrossOriginMutation({
    method: 'POST',
    url: '/api/orgs',
    headers: { host: 'cloud.example.test', origin: 'https://cloud.example.test', 'x-forwarded-proto': 'https' }
  }), false);
});

test('cross-origin and opaque-origin mutations are rejected', () => {
  for (const origin of ['https://attacker.example', 'null', 'not a url']) {
    assert.equal(isCrossOriginMutation({
      method: 'POST',
      url: '/api/orgs',
      headers: { host: 'cloud.example.test', origin }
    }), true);
  }
});

test('origin scheme must match the externally visible request scheme', () => {
  assert.equal(isCrossOriginMutation({
    method: 'POST',
    url: '/api/orgs',
    headers: { host: 'cloud.example.test', origin: 'http://cloud.example.test', 'x-forwarded-proto': 'https' }
  }), true);
});

test('Fetch Metadata blocks cross-site mutations even without Origin', () => {
  assert.equal(isCrossOriginMutation({
    method: 'PATCH',
    url: '/api/agents/123',
    headers: { host: 'cloud.example.test', 'sec-fetch-site': 'cross-site' }
  }), true);
});

test('safe methods and bearer-authenticated gateway ingestion bypass cookie CSRF checks', () => {
  assert.equal(isCrossOriginMutation({
    method: 'GET',
    url: '/api/orgs',
    headers: { host: 'cloud.example.test', origin: 'https://attacker.example' }
  }), false);
  assert.equal(isCrossOriginMutation({
    method: 'POST',
    url: '/api/gateway/events',
    headers: { host: 'cloud.example.test', origin: 'https://attacker.example', authorization: 'Bearer high-entropy-token' }
  }), false);
});

test('login limiter isolates keys and resets after its window', () => {
  let now = 1_000;
  const limiter = createLoginRateLimiter({ windowMs: 5_000, maxAttempts: 2, now: () => now });

  assert.equal(limiter.consume('client-a').allowed, true);
  assert.equal(limiter.consume('client-a').allowed, true);
  const blocked = limiter.consume('client-a');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 5);
  assert.equal(limiter.consume('client-b').allowed, true);

  now += 5_000;
  assert.equal(limiter.consume('client-a').allowed, true);
});

test('login limiter uses the proxy-appended client address', () => {
  assert.equal(loginRateLimitKey({
    headers: { 'x-forwarded-for': '198.51.100.20, 203.0.113.7' },
    socket: { remoteAddress: '127.0.0.1' }
  }), '203.0.113.7');
});
