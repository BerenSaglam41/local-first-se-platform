# ADR-0021: ASK_TEAM Answers Must Engage the Real Question, Not Just Report Idle Status

## Status
Approved

## Context
Live-reported during real usage: a `[ASK_TEAM]` broadcast's real per-worker answers (each one a
genuine, separate reasoning call through that worker's own assigned provider — never fabricated,
see ADR-0014) read as near-identical, templated status pings across multiple different workers —
e.g. Bob and Charlie both answering with essentially "Merhaba, iyiyim, teşekkürler, şu an aktif bir
görevim yok" regardless of what was actually asked. The user's concrete complaint: it didn't feel
like the team was genuinely discussing the question together, "gerçek insanmis gibi" (like real
people) — reading as a health-check response, not a colleague's actual reaction to a specific
question.

The root cause was in the prompt itself (`tui_app.tsx`'s ASK_TEAM handler), not a model or
architecture limitation: the system prompt sent to each worker read *"Şu an elinde aktif bir görev
yoksa bunu olduğu gibi söyle, uydurma"* ("if you don't currently have an active task, just say so
as-is, don't make things up"). This directly instructs the model that idleness is an acceptable,
sufficient answer on its own — so when idle (the common case for a broadcast "how's everyone
doing" question), every worker converged on the same minimal, honest-but-empty status report,
because the prompt never asked them to actually engage with the question's content.

## Decision
Rewrote the ASK_TEAM system prompt to:
- Explicitly quote the real question text back to the worker (previously implied only via the
  separate `userMessage`, now stated directly in the instructions too).
- Require a genuine, specialty-flavored reaction to the question's actual content — a real
  observation, opinion, or angle from that worker's own role — not just a status report.
- Keep the existing, correct honesty constraint (never fabricate an active task) but explicitly
  forbid using idleness as an excuse to skip engaging with the question.

### Alternatives considered
1. **Fabricate more "personality"** (e.g. instruct each worker to invent hobbies, moods, or
   small-talk) to seem more human. Rejected: contradicts this project's own honesty principles
   (ADR-0009, ADR-0013) — the goal is a genuine reaction to a real question, not invented color.
2. **Only fix this for idle workers, leave busy workers' prompt unchanged.** Rejected as
   unnecessary complexity: a worker with real, active work already has real content to report and
   was never the source of the complaint; the same, single prompt correctly produces substantive
   answers in both cases without a branch.

## Consequences
- ASK_TEAM answers should now differ meaningfully between workers on the same question (each
  answering from their own specialty's real angle) instead of converging on the same idle-status
  template, addressing the reported "doesn't feel like a real team discussion" complaint.
- This is a prompt-engineering change, not a deterministic code fix — its effect depends on model
  behavior and cannot be asserted by a unit test the way the other fixes in this session's ADRs
  were; verifying it requires another real, live ASK_TEAM run and reading the actual responses.
- Requires a rebuild (`npm run build`) and TUI restart to take effect in an already-running
  session.
