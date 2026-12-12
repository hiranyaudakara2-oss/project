# TECH QUIZ ARENA — Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity & PII Isolation**: `email`, `fullName`, `schoolName`, and `birthday` reside exclusively in `users/{uid}/private/info` and are readable only by the owner or verified admin (`hiranyaudakara2@gmail.com` with `email_verified == true`). Public leaderboard documents (`users/{uid}`, `leaderboard/{uid}`) contain zero PII.
2. **Unique Player IDs**: Every user reserves one unique 5-character uppercase alphanumeric ID in `playerIds/{playerId}` pointing to their `uid`. `playerId` and `uid` are immutable once created.
3. **Anti-Cheat Progression**: New accounts initialize at `xp: 0`, `level: 1`, `rankPoints: 0`, `gamesPlayed: 0`, `isSuspended: false`. Users cannot grant themselves admin privileges, unsuspend themselves, or modify XP/rank points outside bounded match increments.
4. **Ranked Gate & Weekly Limit**: `rankedMatches` creation requires `level >= 3` and `weeklyMatchesPlayed < 3` on the player's server-verified Firestore user doc.
5. **Event Time Locking**: `eventParticipants` creation requires the referenced event to be published and `request.time` to fall strictly between `event.startAt` and `event.endAt`. One entry per `(eventId, uid)` via deterministic doc ID `${eventId}_${uid}`.
6. **Admin Isolation & Audit**: Only verified `hiranyaudakara2@gmail.com` (`email_verified == true`) can write `subjects`, `questions`, `events`, `notifications`, `appSettings`, `rankedSeasons`, or create immutable `adminLogs`.

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Shadow Field Injection on Profile Create**: Creating `users/{uid}` with extra ghost key `isAdmin: true`.
2. **XP Spoofing on Profile Create**: Creating `users/{uid}` with `xp: 99999` or `level: 50`.
3. **Self-Unsuspend / Stat Tampering**: Updating `users/{uid}` to set `isSuspended: false` or `xp: existing.xp + 10000`.
4. **Cross-User PII Read**: Authenticated non-admin reading `users/{otherUid}/private/info`.
5. **Unverified Admin Email Spoof**: Request with `token.email == 'hiranyaudakara2@gmail.com'` and `token.email_verified == false` attempting to write `questions/{qid}`.
6. **ID Poisoning**: Creating document with 2KB invalid characters in `{matchId}` or `{roomId}`.
7. **Unauthenticated List Scraping**: Unauthenticated client running `list` on `users` or `questions`.
8. **Under-Level Ranked Match**: Level 2 player attempting to create `rankedMatches/{matchId}`.
9. **Weekly Ranked Cap Bypass**: Player with `weeklyMatchesPlayed == 3` attempting a 4th `rankedMatches/{matchId}`.
10. **Expired Event Submission**: Player creating `eventParticipants/{eventId}_{uid}` after `event.endAt`.
11. **Duplicate Event Entry**: Player creating second `eventParticipants` doc with forged ID.
12. **Audit Log Tampering**: Even an admin attempting to `update` or `delete` `adminLogs/{logId}`.
