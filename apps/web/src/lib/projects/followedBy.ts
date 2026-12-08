/* Which project follows each investment account, and how a project form's picked
   accounts split into plain links and moves from another project. Pure.
   The API refuses an account another project follows (400 "already feeds another
   project"), so the form sends those through the move endpoint instead. */

export interface FollowedBy { projectId: string; projectName: string }

export interface AccountMove { accountId: string; fromProjectId: string; fromProjectName: string }

/** accountId → the project that follows it, skipping `editingId` (its own accounts are not a move). */
export function followedByMap(projects: { id: string; name: string; accounts?: { id: string }[] }[], editingId?: string | null): Map<string, FollowedBy> {
  const m = new Map<string, FollowedBy>();
  for (const p of projects) {
    if (p.id === editingId) continue;
    for (const a of p.accounts ?? []) m.set(a.id, { projectId: p.id, projectName: p.name });
  }
  return m;
}

/** The ids to send as `bankAccountIds` and the accounts to move over once the project exists. */
export function splitAccountIds(ids: string[], followedBy: Map<string, FollowedBy>): { link: string[]; move: AccountMove[] } {
  const link: string[] = [];
  const move: AccountMove[] = [];
  for (const accountId of ids) {
    const by = followedBy.get(accountId);
    if (by) move.push({ accountId, fromProjectId: by.projectId, fromProjectName: by.projectName });
    else link.push(accountId);
  }
  return { link, move };
}
