import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageOrganizationRole } from '../src/access-control.js';

test('organization owners and admins can manage organization settings', () => {
  assert.equal(canManageOrganizationRole('owner'), true);
  assert.equal(canManageOrganizationRole('admin'), true);
});

test('platform administrators can manage organizations', () => {
  assert.equal(canManageOrganizationRole('platform_admin'), true);
});

test('ordinary members, viewers, missing and unknown roles are read-only', () => {
  for (const role of ['member', 'viewer', '', null, undefined, 'unknown']) {
    assert.equal(canManageOrganizationRole(role), false, String(role));
  }
});
