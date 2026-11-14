# Implementation Progress

> Canonical implementation tracker owned by the Ouro Engineer. Lead and Reviewer may read but must not modify this file. Checkboxes represent verified implementation, validation, and corresponding commit completion, not review approval or PR/merge status. Preserve completed history across milestones.


## Milestone 1: Ouro Foundation

- [x] Phase 1: Real PostgreSQL Correctness
  - [x] Item 1.1: Prove local PostgreSQL migrations and reconciliation
    - [x] Subitem 1.1.1: Disposable local PostgreSQL integration harness
    - [x] Subitem 1.1.2: Real local migration idempotency tests
    - [x] Subitem 1.1.3: Real local reconciliation and persistence tests

    Commits: `a4bdae8`, `3409fd4`, `347b2e5`; fixes `ce6b575`, `4307745`, `3065803`, `8428372`, `7d516ba`
    Validation: 11/11 integration tests pass locally; CI run `43412697061`
  - [x] Item 1.2: Prove external PostgreSQL selection and fail-safe behavior
    - [x] Subitem 1.2.1: Disposable external PostgreSQL fixture and migration tests
    - [x] Subitem 1.2.2: External mode fail-safe and outage tests

    Commits: `3aa9cac`, `c13d4e0`; fix `66a0786`
    Validation: external migration and fail-safe/outage tests pass locally; CI run `43412697061`
- [x] Phase 2: Authenticated Controller Boundary
  - [x] Item 2.1: Wire production identity and owner dashboard authentication
    - [x] Subitem 2.1.1: Server-side bearer identity configuration and validation
    - [x] Subitem 2.1.2: Owner login, logout and expiring PostgreSQL sessions
    - [x] Subitem 2.1.3: Next.js proxy session gate and backend credential protection

    Commits: phase-2 (sessions, auth routes, proxy)
    Validation: npm test 57/57; npm run lint; npm run build
  - [x] Item 2.2: Enforce Controller authorization, validation and request context
    - [x] Subitem 2.2.1: Centralized route authentication and role checks
    - [x] Subitem 2.2.2: Request validation, common errors and request context logging

    Commits: phase-2 (api boundary)
    Validation: npm test 57/57; npm run lint; npm run build
- [x] Phase 3: Durable Audit and Outbox Proof
  - [x] Item 3.1: Prove atomic state, audit and outbox persistence
    - [x] Subitem 3.1.1: Atomic commit and rollback tests (test-only state fixture table; success commits state, audit and outbox; injected failure at each write rolls back all three)

    Commits: `a8fbbaa`
    Validation: phase3-atomic.test.ts (2 tests) pass on real PostgreSQL
  - [x] Item 3.2: Harden and verify outbox claiming, retry and worker interruption
    - [x] Subitem 3.2.1: Claimed timestamp migration and reclaim support in PgOutboxStore
    - [x] Subitem 3.2.2: Concurrent claim exclusivity on real PostgreSQL
    - [x] Subitem 3.2.3: Handler failure retry scheduling on real PostgreSQL
    - [x] Subitem 3.2.4: Worker interruption reclaim and subsequent delivery on real PostgreSQL
    - [x] Subitem 3.2.5: Overlapping processOutbox tick guard in worker

    Commits: `8f722be`, `bf2ff14`, `f12eef6`, `e9c0e60`, `7385498`
    Validation: phase3-outbox-claim.test.ts, phase3-outbox-retry.test.ts, phase3-outbox-reclaim.test.ts, worker.test.ts pass; lint and build pass
- [x] Phase 3 Review Corrections (Round 1)
  - [x] RC-1: processOutbox resilient batch handling (F1)
  - [x] RC-2: InMemoryOutboxStore.reclaim honors staleBefore (F2)
  - [x] RC-3: PgOutboxStore.fail clears claimedAt (F3)
- [ ] Phase 4: CI/CD and Milestone Acceptance
  - [ ] Item 4.1: Produce a versioned production application artifact in CI
    - [ ] Subitem 4.1.1: Docker build and SHA-tagged image artifact workflow
  - [ ] Item 4.2: Deploy through shared reconciliation to the existing development environment
    - [ ] Subitem 4.2.1: Finite deployment script and protected target validation
  - [ ] Item 4.3: Run two-release persistence and complete M1 acceptance
    - [ ] Subitem 4.3.1: Two-release persistence evidence and M1 checklist

## Notes

- Documentation update merged in `ee2547d` (dynamic channels, work intake, change records, Controller-managed incident routing) affects M2/M5/M6 scope only. M1 phases, items and exit criteria are unchanged.
- Deploy workflow still fails before creating jobs (`43412695466`), matching the Phase 4 blocker.

## Refactor: ORM adoption (Drizzle) + Express + layout moves (branch refactor/orm_and_express)

- Cross-cutting refactor: adopted Drizzle ORM, Express controller, moved sources under src/cli, src/store, src/dashboard.
- Consolidated database password handling and URL construction into secrets/database.env (DATABASE_URL inline); removed resolveDatabaseUrl builder.
- Unified external-mode env vars to POSTGRES_*; removed conditional env fallbacks.
- Fixed Dockerfile dashboard path and env var names.
- Fixed package root resolution for moved provision module.
- Dashboard migration count now reads drizzle.__drizzle_migrations.
