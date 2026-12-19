# CutFlow Studio Cloud & Team Security Spec

## 1. Data Invariants
1. User emails (PII) live strictly in `/users/{userId}` and can only be read or written by the authenticated owner (`request.auth.uid == userId`).
2. Team member records (`/teams/{teamId}/members/{memberId}`) never store email addresses or PII.
3. Team workspaces and team projects (`/teams/{teamId}/**`) are strictly accessible only to verified, authenticated current members of `/teams/{teamId}/members/{request.auth.uid}`.
4. Membership revocation (deleting `/teams/{teamId}/members/{memberId}`) immediately revokes access to the team and all team projects.
5. Team invite codes (`/teamCodes/{joinCode}`) support exact `get` only and deny `list` queries completely so attackers cannot enumerate teams.
6. Joining a team requires a valid existing `/teamCodes/{joinCode}` mapping to `teamId`, strictly assigns `role: "editor"`, and writes both member doc and user membership index atomically (`existsAfter`).
7. Personal projects (`/users/{userId}/projects/{projectId}`) are strictly owner-only.
8. Project metadata `version` must start at `1` on create and strictly increment by `1` on update (optimistic concurrency control prevents silent overwrites when two teammates open the same project).
9. All `createdAt`, `updatedAt`, and `joinedAt` timestamps must match `request.time`.
10. All document IDs match `^[a-zA-Z0-9_\-]+$` and are bounded to `<= 128` characters.

## 2. The "Dirty Dozen" Attack Payloads
1. Unauthenticated read of `/users/alice/projects/p1` -> DENIED
2. Authenticated Bob reading Alice's PII at `/users/alice` -> DENIED
3. Authenticated Bob listing `/teamCodes` to scrape join codes -> DENIED
4. Self-assigning `role: "owner"` when joining another user's team -> DENIED
5. Joining a team with a fabricated `joinCodeUsed: "FAKE99"` -> DENIED
6. Unverified email account (`email_verified: false`) attempting to create a project -> DENIED
7. Shadow field injection (`isAdmin: true`) on `/users/alice` or `/teams/t1` -> DENIED
8. Spoofing `ownerId` to another user's UID on project create -> DENIED
9. Oversized document ID (200 chars) or junk characters in `{projectId}` -> DENIED
10. Tampering with `createdAt` or `ownerId` on project update -> DENIED
11. Silent overwrite with stale/non-incremented `version` (`version: 1` -> `version: 1`) -> DENIED
12. Former removed team member reading `/teams/t1/projects/p1/data/state` -> DENIED
