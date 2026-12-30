export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const REQUEST_STATUSES = ['pending', 'inprogress', 'done', 'canceled'];

export const ROLES = ['donor', 'volunteer', 'admin'];

export const USER_STATUSES = ['active', 'blocked'];

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeRole(role) {
  if (role === 'admin' || role === 'volunteer') return role;
  return 'donor';
}
