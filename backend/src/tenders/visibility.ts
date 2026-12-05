import type { Prisma, TenderStatus } from '@prisma/client';
import { STATUS_MODULE, VISIBILITY } from '../auth/permissions';

export type Scope = 'ALL' | 'STAGE' | 'OWN';

/** Which tenders a user can see, from their role's permissions (set on the Roles page). */
export function scopeOf(permissions: string[]): Scope {
  if (permissions.includes(VISIBILITY.all)) return 'ALL';
  if (permissions.includes(VISIBILITY.ownOnly)) return 'OWN';
  return 'STAGE';
}

/** Statuses whose stage this user's role can work on (e.g. Tech → review, costing, team). */
export function editableStatuses(permissions: string[]): TenderStatus[] {
  return Object.entries(STATUS_MODULE)
    .filter(([, mod]) => permissions.includes(`${mod}.edit`))
    .map(([status]) => status as TenderStatus);
}

export interface TenderAccessFacts {
  status: string;
  ownerId: string | null;
  createdById: string;
  projectManagerId: string | null;
  teamUserIds: string[];
  tecAttendeeIds: string[];
  prebidAttendeeIds: string[];
  actorIds: string[]; // anyone who did a step on it (e.g. the Tech who said Yes)
}

/** True if the user owns the tender, is part of it, or has done a step on it. */
export function isInvolved(t: TenderAccessFacts, userId: string): boolean {
  const owner = t.ownerId ?? t.createdById;
  return (
    owner === userId ||
    t.projectManagerId === userId ||
    t.teamUserIds.includes(userId) ||
    t.tecAttendeeIds.includes(userId) ||
    t.prebidAttendeeIds.includes(userId) ||
    t.actorIds.includes(userId)
  );
}

export function canSeeTender(t: TenderAccessFacts, user: { id: string; permissions: string[] }): boolean {
  const scope = scopeOf(user.permissions);
  if (scope === 'ALL') return true;
  if (isInvolved(t, user.id)) return true;
  return scope === 'STAGE' && (editableStatuses(user.permissions) as string[]).includes(t.status);
}

/** The same rule as a Prisma `where` for the tender list. Returns {} for "All tenders". */
export function visibilityWhere(user: { id: string; permissions: string[] }): Prisma.TenderWhereInput {
  const scope = scopeOf(user.permissions);
  if (scope === 'ALL') return {};
  const involved: Prisma.TenderWhereInput[] = [
    { ownerId: user.id },
    { ownerId: null, createdById: user.id },
    { projectManagerId: user.id },
    { teamMembers: { some: { userId: user.id } } },
    { tecAttendees: { some: { userId: user.id } } },
    { prebidAttendees: { some: { userId: user.id } } },
    { activityLogs: { some: { userId: user.id } } },
  ];
  const atMyStages: Prisma.TenderWhereInput[] =
    scope === 'STAGE' ? [{ status: { in: editableStatuses(user.permissions) } }] : [];
  return { OR: [...involved, ...atMyStages] };
}
