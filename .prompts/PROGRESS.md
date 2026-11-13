# Implementation Progress

## Milestone 1: Ouro Foundation

- [ ] Phase 1: Real PostgreSQL Correctness
  - [x] Item 1.1: Prove local PostgreSQL migrations and reconciliation
    - [x] Subitem 1.1.1: Disposable local PostgreSQL integration harness
    - [x] Subitem 1.1.2: Real local migration idempotency tests
    - [x] Subitem 1.1.3: Real local reconciliation and persistence tests
  - [x] Item 1.2: Prove external PostgreSQL selection and fail-safe behavior
    - [x] Subitem 1.2.1: Disposable external PostgreSQL fixture and migration tests
    - [ ] Subitem 1.2.2: External mode fail-safe and outage tests
- [ ] Phase 2: Authenticated Controller Boundary
  - [ ] Item 2.1: Wire production identity and owner dashboard authentication
    - [ ] Subitem 2.1.1: Server-side bearer identity configuration and validation
    - [ ] Subitem 2.1.2: Owner login, logout and expiring PostgreSQL sessions
    - [ ] Subitem 2.1.3: Next.js proxy session gate and backend credential protection
  - [ ] Item 2.2: Enforce Controller authorization, validation and request context
    - [ ] Subitem 2.2.1: Centralized route authentication and role checks
    - [ ] Subitem 2.2.2: Request validation, common errors and request context logging
- [ ] Phase 3: Durable Audit and Outbox Proof
  - [ ] Item 3.1: Prove atomic state, audit and outbox persistence
    - [ ] Subitem 3.1.1: Real PostgreSQL commit and rollback tests
  - [ ] Item 3.2: Harden and verify outbox claiming, retry and worker interruption
    - [ ] Subitem 3.2.1: Concurrent claim and retry behavior tests
    - [ ] Subitem 3.2.2: Worker interruption and reclaim behavior
- [ ] Phase 4: CI/CD and Milestone Acceptance
  - [ ] Item 4.1: Produce a versioned production application artifact in CI
    - [ ] Subitem 4.1.1: Docker build and SHA-tagged image artifact workflow
  - [ ] Item 4.2: Deploy through shared reconciliation to the existing development environment
    - [ ] Subitem 4.2.1: Finite deployment script and protected target validation
  - [ ] Item 4.3: Run two-release persistence and complete M1 acceptance
    - [ ] Subitem 4.3.1: Two-release persistence evidence and M1 checklist
