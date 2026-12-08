import type { Prisma } from '@prisma/client';
import { STEP_MODULES, VISIBILITY } from '../auth/permissions';

export type Scope = 'ALL' | 'STAGE' | 'ASSIGNED' | 'OWN';

/** Which tenders a user can see, from their role's permissions (set on the Roles page). */
export function scopeOf(permissions: string[]): Scope {
  if (permissions.includes(VISIBILITY.all)) return 'ALL';
  if (permissions.includes(VISIBILITY.ownOnly)) return 'OWN';
  if (permissions.includes(VISIBILITY.assigned)) return 'ASSIGNED';
  return 'STAGE';
}

/** Steps (1–16) this user's role can work on, e.g. Tech → 2, 3, 6, 14. */
export function editableSteps(permissions: string[]): number[] {
  return Object.entries(STEP_MODULES)
    .filter(([, mods]) => mods.some((m) => permissions.includes(`${m}.edit`)))
    .map(([step]) => Number(step));
}

export interface TenderAccessFacts {
  currentStep: number;
  state: string;
  ownerId: string | null;
  createdById: string;
  projectManagerId: string | null;
  tecAttendeeIds: string[];
  prebidAttendeeIds: string[];
  actorIds: string[]; // anyone who did a step on it (e.g. the Tech who said Yes)
  coWorkerIds?: string[];
  techAssigneeId?: string | null;
}

/** True if the user owns the tender, is part of it, or has done a step on it. */
export function isInvolved(t: TenderAccessFacts, userId: string): boolean {
  const owner = t.ownerId ?? t.createdById;
  return (
    owner === userId ||
    t.projectManagerId === userId ||
    t.tecAttendeeIds.includes(userId) ||
    t.prebidAttendeeIds.includes(userId) ||
    t.actorIds.includes(userId) ||
    (t.coWorkerIds ?? []).includes(userId)
  );
}

/** A tender is "at a step" while open (bid flow) or won (order steps 11–14). */
const active = (state: string) => state === 'OPEN' || state === 'WON' || state === 'WON_MATCHED';

export function canSeeTender(t: TenderAccessFacts, user: { id: string; permissions: string[] }): boolean {
  const scope = scopeOf(user.permissions);
  if (scope === 'ALL') return true;
  if (isInvolved(t, user.id)) return true;
  if (scope === 'ASSIGNED') return t.techAssigneeId === user.id;
  return scope === 'STAGE' && active(t.state) && editableSteps(user.permissions).includes(t.currentStep);
}

/** The same rule as a Prisma `where` for lists. Returns {} for "All tenders". */
export function visibilityWhere(user: { id: string; permissions: string[] }): Prisma.TenderWhereInput {
  const scope = scopeOf(user.permissions);
  if (scope === 'ALL') return {};
  const involved: Prisma.TenderWhereInput[] = [
    { ownerId: user.id },
    { ownerId: null, createdById: user.id },
    { projectManagerId: user.id },
    { tecAttendees: { some: { userId: user.id } } },
    { prebidAttendees: { some: { userId: user.id } } },
    { activityLogs: { some: { userId: user.id } } },
    { coWorkers: { some: { userId: user.id } } },
    ...(scope === 'ASSIGNED' ? [{ techAssigneeId: user.id }] : []),
  ];
  const atMySteps: Prisma.TenderWhereInput[] =
    scope === 'STAGE' ? [{ currentStep: { in: editableSteps(user.permissions) }, state: { in: ['OPEN', 'WON', 'WON_MATCHED'] } }] : [];
  return { OR: [...involved, ...atMySteps] };
}
