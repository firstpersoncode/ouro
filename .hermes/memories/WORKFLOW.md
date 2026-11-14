# Ouro Autonomous Workflow State

This file is the durable orchestration state for the three-agent Ouro workflow.

It is owned by Lead. Engineer and Reviewer may read it but must not modify it.

The canonical shared artifacts are:

- `docs/` for project requirements, architecture, workflows, and technical guidance.
- `.hermes/memories/PLANS.md` for exactly one active milestone plan.
- `.hermes/memories/PROGRESS.md` for implementation breakdown and actual execution state.
- `.hermes/memories/WORKFLOW.md` for orchestration state and next actor.
- `.hermes/memories/reviews/` for review reports preserved by Lead.
- Git history and repository state for actual implementation evidence.

---

## 1. Current Workflow State

**State:** `BLOCKED`

**Next Actor:** `lead`

**Active Milestone:** `M1`

**Active Milestone Name:** `Ouro Foundation`

**Active Plan:** `.hermes/memories/PLANS.md`

**Expected Next Phase:** `Phase 4, CI/CD and Milestone Acceptance`

**Phase Status Confidence:** `VERIFIED`

**Engineer Status:** `WAITING_FOR_OWNER_DEPENDENCY`

**Reviewer Status:** `WAITING_FOR_REVIEW_ASSIGNMENT`

**Review Round:** `0`

**Candidate Base Commit:** `73611c7`

**Candidate Head Commit:** `NOT_SET`

**Review Approval:** `NOT_GRANTED`

**Pull Request Status:** `MERGED (#12)`

**Target Branch:** `master`

---

## 2. Initial Reconciliation Required

The following facts are recorded in the supplied plan and progress tracker. They must be verified against the actual repository before implementation resumes.

1. `PROGRESS.md` marks Phase 1, Real PostgreSQL Correctness, complete.
2. `PROGRESS.md` marks Phase 2, Authenticated Controller Boundary, complete.
3. `PROGRESS.md` records Phase 3, Durable Audit and Outbox Proof, as the next pending phase.
4. `PLANS.md` records Phase 1 as merged in PR #6.
5. `PLANS.md` records Phase 2 commits on `implementation/phase-2-authenticated-controller-boundary`.
6. `PROGRESS.md` contains an additional cross-cutting note for `refactor/orm_and_express`, but this work is not represented as a milestone, phase, planner TODO, or implementation subitem.
7. The planning snapshot references `docs/6.RoadMap.md`, while the requested roadmap entrypoint is `docs/6.RoadMap.md`. Lead must verify which file exists and which one is canonical.

Before directing Engineer to Phase 3, Lead must:

- Inspect the current branch and working tree.
- Fetch and inspect relevant remote branches when available.
- Verify Phase 1 and Phase 2 commits and PR merge state.
- Verify whether the ORM/Express refactor is merged, still active, or required by Phase 3.
- Confirm the active codebase still matches the plan's assumptions and file paths.
- Recheck the relevant documentation and dependencies.
- Confirm no documented owner approval gate blocks execution.

Do not assume the recorded checkboxes or historical snapshot are live truth.

Do not restart Phase 2 merely because the old planning note contained an outdated authorization statement. Resolve the discrepancy from Git, PR, and review evidence.

Do not begin Phase 3 until Lead completes this reconciliation.

---

## 3. Agent Roles and Artifact Ownership

| Agent | Skill | Owns | Must not modify |
|---|---|---|---|
| Lead | `planner` | `PLANS.md`, `WORKFLOW.md`, archived plans, preserved review reports | Application source, `PROGRESS.md` |
| Engineer | `executor`, then `delivery` after approval | Application implementation, tests, `PROGRESS.md`, commits, PR creation | `PLANS.md`, `WORKFLOW.md`, review reports |
| Reviewer | `reviewer` | Independent assessment returned to Lead | All repository files, code, tests, plans, progress, configuration |

The `delivery` skill is not a fourth persistent agent. Engineer loads it only after independent review approval.

The Reviewer returns reports through its Herdr session. Lead preserves those reports in the reviews directory.

---

## 4. Workflow State Machine

Use only these states:

| State | Meaning | Next actor |
|---|---|---|
| `NEEDS_PLAN` | No active milestone plan exists | Lead |
| `PLAN_READY` | One milestone plan is ready and its scope is verified | Lead assigns Engineer |
| `IMPLEMENTING` | Engineer is implementing approved work | Engineer, Lead supervises |
| `BLOCKED` | A required decision, dependency, or approval prevents safe progress | Lead, then user when necessary |
| `PHASE_READY_FOR_REVIEW` | Phase implementation is complete, committed, validated, and frozen | Lead |
| `UNDER_REVIEW` | Reviewer is inspecting an exact candidate commit range | Reviewer |
| `CORRECTIONS_REQUIRED` | Lead has accepted findings that require correction | Engineer |
| `REVIEW_APPROVED` | Reviewer approved the exact candidate commit | Lead verifies |
| `PR_IN_PROGRESS` | Engineer is running the delivery skill | Engineer |
| `AWAITING_MERGE` | PR exists and merge is not yet confirmed | Lead monitors |
| `MILESTONE_COMPLETE` | All required milestone conditions and integration gates are satisfied | Lead |
| `RECONCILE_EXISTING_STATE` | Recorded plan/progress and actual repository state must be reconciled | Lead |

Do not infer state from an agent's conversational claim alone. Verify the shared files and repository state.

---

## 5. One Active Milestone Rule

`PLANS.md` is an active milestone slot.

It must contain exactly one milestone.

When `PLANS.md` is absent or empty:

1. Lead reads `docs/6.RoadMap.md`.
2. Lead recursively discovers relevant documentation under `docs/`.
3. Lead inspects the current repository and `PROGRESS.md`.
4. Lead identifies the next eligible milestone.
5. Lead writes only that milestone to `PLANS.md`.
6. Lead updates this file to `PLAN_READY`.

If `docs/6.RoadMap.md` is absent, Lead must identify the actual canonical roadmap document by recursively inspecting `docs/`, document the path discrepancy here, and follow that verified source. Lead must not create or rename roadmap files.

When `PLANS.md` already contains an active milestone:

1. Lead preserves it.
2. Lead verifies it against documentation and actual repository state.
3. Lead reads `PROGRESS.md`.
4. Lead identifies the next eligible phase or TODO.
5. Lead assigns Engineer to continue.

Do not plan future milestones in the active plan.

Do not archive or clear the plan until the active milestone is complete.

---

## 6. Parallel Implementation Coordination

Lead and Engineer may work concurrently.

Lead coordinates scope and inspects completed implementation boundaries while Engineer implements.

Engineer is the only writer of application code and `PROGRESS.md`.

Lead is the only writer of `PLANS.md` and this workflow file.

Do not let Lead and Engineer modify the same authoritative artifact.

Lead should inspect committed subitems and reported validation results. If an urgent architecture or safety issue appears in an in-progress change, Lead may ask Engineer to pause at a safe point.

After every completed subitem, Engineer reports its subitem ID, documentation references, implementation summary, validation, commit, working-tree state, and next eligible work.

Lead records orchestration decisions and next actor here.

---

## 7. Phase Review Snapshot

Before every phase review, Lead records:

**Milestone:**

**Phase:**

**Planner TODO Items:**

**Implementation Subitems:**

**Review Base Commit:**

**Candidate Head Commit:**

**Source Branch:**

**Working Tree:** Must be clean for the candidate snapshot.

**Review Round:**

**Reviewer Assignment Time:**

**Previous Review Report:**

Reviewer must inspect the exact base-to-candidate range.

Engineer must not modify the candidate while it is under review.

If new material changes are made, Lead must establish a new candidate commit and request another review.

---

## 8. Finding Lifecycle

Each finding must have a stable ID, for example `M1-P3-R1-F001`.

Use these statuses:

- `OPEN`
- `FIX_REQUIRED`
- `FIXED_AWAITING_REVIEW`
- `REJECTED_WITH_REASON`
- `AWAITING_OWNER_DECISION`
- `ACCEPTED_RISK`
- `CLOSED`

Lead triages findings and assigns valid fixes to Engineer.

Engineer reports the corrective commit and validation evidence.

Reviewer independently verifies the correction.

Do not mark a finding closed merely because Engineer says it is fixed.

Do not approve a phase with unresolved required findings.

A material finding requiring an architectural or requirement decision must be escalated to the user.

---

## 9. PR and Milestone Closure

Engineer may invoke the `delivery` skill only after:

1. Reviewer explicitly approves the exact candidate commit.
2. Lead verifies the approved candidate is still the branch HEAD.
3. No unreviewed material changes exist.
4. Required validation and implementation conditions are satisfied.

Engineer creates the PR against `master` and verifies its URL and status.

No agent merges the PR unless the user separately authorizes a merge workflow.

The milestone remains active while required PRs are unmerged.

After required PRs are merged, Lead verifies the integrated result and every milestone exit criterion. Only then may Lead archive the completed plan, clear `PLANS.md`, and set state to `NEEDS_PLAN`.

---

## 10. Herdr Agent Names

Expected live agent names:

- `lead`
- `engineer`
- `reviewer`

These are Herdr live-agent names, not Hermes profile names.

Expected Hermes profile mapping:

- `ouro-lead` uses the `planner` skill.
- `ouro-engineer` uses the `executor` skill and loads `delivery` after approval.
- `ouro-reviewer` uses the `reviewer` skill.

A Herdr restart may clear live agent aliases. Recheck `herdr agent list` and relaunch or rename agents as needed.

---

## 11. Blocker Register

Record every blocker that prevents safe progress. Do not leave blockers only in narrative notes or chat.

Use one entry per blocker with these fields:

- **ID:** stable blocker identifier, for example `M1-P4-B001`.
- **State:** `OPEN`, `WAITING_OWNER`, `WAITING_DEPENDENCY`, `RESOLVED`, or `ACCEPTED_RISK`.
- **Scope:** affected milestone, phase, planner TODO item, or artifact.
- **Owner:** agent or human responsible for resolution.
- **Required input or decision:** exact missing information, credential, host, approval, or decision.
- **Impact:** what cannot proceed while the blocker is open.
- **Unblock action:** the concrete action that closes the blocker.
- **Evidence:** where the blocker and its resolution are recorded.

### Current blockers

- **ID:** `M1-P4-B001`
  - **State:** `WAITING_OWNER`
  - **Scope:** M1 Phase 4, TODO 4.2 and 4.3
  - **Owner:** repository owner/operator
  - **Required input or decision:** provisioned development host address or alias, protected SSH credential reference, existing deployment path, existing configuration path, and external PostgreSQL test target details
  - **Impact:** Phase 4 implementation and validation cannot proceed; M1 cannot close
  - **Unblock action:** provide the listed deployment inputs and confirm development deployment authorization
  - **Evidence:** `.hermes/memories/PLANS.md` Phase 4 dependencies; this register

- **ID:** `M1-P4-B002`
  - **State:** `WAITING_OWNER`
  - **Scope:** M1 Phase 4, TODO 4.3
  - **Owner:** repository owner
  - **Required input or decision:** production deployment approval gate authorization if production deployment evidence is required
  - **Impact:** production deployment acceptance cannot be claimed without the documented owner approval
  - **Unblock action:** record explicit owner approval before any production deployment
  - **Evidence:** docs/4.SystemDesign.md owner approval gates; docs/6.RoadMap.md M1 exit criteria

No other implementation work is authorized by this workflow record while `M1-P4-B001` remains open.
