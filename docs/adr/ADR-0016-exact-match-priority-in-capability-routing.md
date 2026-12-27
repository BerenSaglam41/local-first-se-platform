# ADR-0016: Exact-Match Priority in Capability Routing (Resolves ADR-0014's Residual)

## Status
Approved

## Context
ADR-0014 named a real, deliberately-unresolved ambiguity: Charlie's exact `'verification'` skill
tag and Eve's compound tags (`'release verification'`, `'verification-before-completion'`) all
contain the word "verification," and `WorkerStore.findBySkill()` (`worker_store.ts:48-57`, prior
version) treated exact and substring matches as equally valid candidates in one combined filter,
sorting the whole set only by `isBusy`. Re-examining it against the actual concern raised — this
ambiguity could cause a real, wrong answer, not just a theoretical one — surfaced that the root
cause was in the matching algorithm itself, not in the specific tag text:

- A generic capability word that is a real, exact tag on one worker (Charlie) is *also*, by
  construction, a substring of any more specific compound tag containing that same word (Eve's).
  Renaming either side's tags only relocates the collision to whatever word they still share —
  Eve's specialty genuinely is a form of verification, so her tags cannot honestly avoid containing
  that word.
- Because exact and substring matches were pooled together before sorting, `emp-charlie` being busy
  was enough to hand a security/reliability verification question to `emp-eve` (release/dependency
  verification) instead — the wrong specialist silently answering, exactly the failure mode ADR-0014
  flagged as a real risk ("sıkıntı yaratabilir").

## Decision
`WorkerStore.findBySkill()` now checks for **exact** matches (normalized skill string equals the
normalized capability string) across *all* candidates first. If one or more exact matches exist,
the busy-preferring sort runs only within that exact-match set and a substring-matched worker is
never considered, regardless of the exact-match worker's `isBusy` state. Substring matching
(`normalized.includes(wanted) || wanted.includes(normalized)`) is now purely a fallback for
capability text with no exact tag anywhere.

This means a busy exact-match specialist is still returned — and the caller
(`WorkerExecutionEngine`'s specialist Q&A path) already has a real, honest way to handle that:
`ReasoningCoordinator.requestReasoning()` rejects a request for an already-busy worker
(`reasoning_coordinator.ts:85-86`, "already executing task ... cannot start a concurrent request"),
and the caller already turns that into `No answer available: ...` (`worker_execution_engine.ts`)
rather than crashing. **A real specialist being honestly unavailable was already an acceptable,
handled outcome; a different specialist silently answering in their place was not.**

### Alternatives considered
1. **Rename Eve's tags to remove the shared substring** (e.g. drop `'verification-before-completion'`,
   reword `'release verification'`). Rejected: her specialty is genuinely a form of verification: any
   honest label for it will keep sharing that root word with Charlie's tag, so this only narrows the
   collision surface rather than removing the underlying algorithmic flaw — the same bug would
   resurface the next time two workers' honest specialties happen to share a word.
2. **When multiple candidates exist (exact + substring), still prefer an idle substring match over a
   busy exact match.** Rejected: this silently substitutes an available generalist for a busy
   specialist on capability-sensitive questions (security, verification) — worse than the existing,
   honest "unavailable" outcome the caller already handles gracefully.
3. **Add a capability-ownership/priority map instead of an exact/fuzzy matching tier.** Considered in
   ADR-0014 and rejected there for being speculative infrastructure beyond the observed problem; the
   tiered-match approach here solves the actual demonstrated case with no new data structure.

## Consequences
- `findBySkill('verification')` now deterministically returns Charlie regardless of Eve's or
  Charlie's busy state; `findBySkill('release verification')` / `findBySkill('verification-before-completion')`
  deterministically return Eve. No ordering-dependent ambiguity remains for this pair.
- This is a general algorithmic fix, not a one-off tag edit: any *future* worker whose honest
  capability tag happens to be a substring of another worker's compound tag is protected by the
  same exact-match-first rule, without needing another ADR each time it happens.
- Added `tests/v2/worker_store_find_by_skill.test.ts` (6 cases): exact-match priority under both
  idle and busy states, correct disambiguation of the compound tags, a regression check for the
  existing single-owner `'backend'` routing used by `workforce_integration.test.ts`, substring
  fallback when no exact tag exists, and `excludeIds` exclusion.
- ADR-0014's "Known, intentionally left residual" is resolved by this ADR.
