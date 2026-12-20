export function canManageOrganizationRole(role) {
  return role === 'owner' || role === 'admin' || role === 'platform_admin';
}
