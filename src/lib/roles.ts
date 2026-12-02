export const roles = ['admin', 'organizer', 'jury', 'participant'] as const

export type Role = (typeof roles)[number]

/** Where each role lands after signing in. Also the only area it may open. */
export const roleHome: Record<Role, string> = {
  admin: '/admin',
  organizer: '/organizer',
  jury: '/jury',
  participant: '/participant',
}

export const roleLabel: Record<Role, string> = {
  admin: 'Admin',
  organizer: 'Organizer',
  jury: 'Jury',
  participant: 'Participant',
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (roles as readonly string[]).includes(value)
}
