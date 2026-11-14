# Ouro Development Plan

> **State verification note:** The repository revision, branch, test, CI, and deployment observations below are a historical planning snapshot. They are not live status. Lead must verify current Git state, PR state, and validation evidence before directing implementation.

## Current State

### Repository

- Branch: `master`.
- Revision: `ee2547d`.
- Working tree: clean during assessment.
- Documentation reviewed: all six Markdown files under `docs/`, including update commits `5553b85` and `fca97bb`.
- Historical planning note: the Hermes `todo_list` was empty before planning. It is not the canonical project tracker; `.hermes/memories/PROGRESS.md` is authoritative for implementation progress.

### Validation evidence

- `npm run lint`: passed locally at Node 22.23.4.
- `npm test`: 42 unit tests plus 11 real-PostgreSQL integration tests passed locally.
- `npm run build`: passed locally.
- CI run `43412697061` passed lint, test and build on `ee2547d`.
- Deploy runs `43412576484` and `43412695466` still fail before creating any jobs. A green CI workflow is not deployment evidence.

### Documentation inventory

- `docs/1.PoC.md`: organizational objectives, decision authority, Controller ownership and architecture acceptance criteria.
- `docs/2.Features.md`: functional capabilities and infrastructure requirements.
- `docs/3.Workflows.md`: operational workflows and their canonical records.
- `docs/4.SystemDesign.md`: component responsibilities, persistence, security, observability and deployment boundaries.
- `docs/5.Setup.md`: configuration, setup, secrets, persistent state and CI/CD reconciliation requirements.
- `docs/6.RoadMap.md`: implementation sequence, milestone scope and exit criteria.

### Implementation assessment

The repository contains a setup CLI, configuration and secret handling, Compose definitions, migrations, API and worker entry points, authentication primitives, audit and outbox stores, and a dashboard shell.

Milestone 1 remains incomplete. Phase 1 and Phase 2 are complete; Phases 3–4 remain:

- Phase 1 closed with disposable local and external PostgreSQL fixtures, real migration idempotency, seeded-data persistence across reconciliation and service replacement, and external fail-safe/outage behavior (PR #6, commits `a4bdae8`–`c13d4e0`).
- Production Compose does not configure the API authenticator.
- `/api/status`, `/api/documents` and `/api/conversations` allow anonymous reads.
- The dashboard lacks an effective application-level owner authentication gate.
- Atomic state, audit and outbox behavior lacks real PostgreSQL commit and rollback evidence.
- Claimed outbox items can remain indefinitely claimed after worker interruption.
- CI compiles source but does not produce a versioned production application artifact.
- `scripts/deploy.sh` starts app and worker processes on the CI runner and can wait indefinitely instead of reconciling an existing deployment host.
- There is no verified two-release exercise proving preservation of records, configuration, secrets and persistent files.

Early M2 work is present:

- Documentation and messaging tables exist in migrations.
- The dashboard exposes read-only document and conversation lists.
- Organizational records, authorized mutations, owner approval gates and document editing remain absent.
- The November 2026 documentation update adds channel registry and template management, conversation orchestration, Work Intake, Change Records and Controller-managed incident routing to later-milestone scope; it leaves M1 scope, deliverables and exit criteria unchanged, but the early messaging schema may need extension when M2 begins.
- The early M2 schema and lists are context only; they do not prove that M1 is complete or activate M2 planning.

## Milestone 1: Ouro Foundation

**Objective:** Complete and verify the existing application, PostgreSQL, authenticated Controller, audit/outbox, CI artifact and shared reconciliation foundation.

**Overall assessment:** Partially implemented. Remaining work must close correctness and acceptance-evidence gaps rather than rewrite the skeleton or add future-milestone features.

**Execution order:** Phase 1 → Phase 2 → Phase 3 → Phase 4.

### Phase 1: Real PostgreSQL Correctness

**Objective:** Verify local and external database modes against real PostgreSQL.

**Expected outcome:** Reproducible migrations, persistent records, one selected canonical database and no silent failover.

**Dependencies:** Existing setup, migration and Compose code; disposable local and external test databases.

**Tasks:**

1. **Prove local PostgreSQL migrations and reconciliation**
   - **Priority:** P1.
   - **Objective:** Replace mock-only database confidence with real migration and persistence behavior.
   - **Scope:** `src/app/migrations.ts`, `src/app/provisioning.ts`, `src/app/reconcile.ts`, narrowly required Compose test/runtime corrections and `test/*`.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 3 and 10 and exits 1, 3, 4 and 8; `docs/5.Setup.md` sections 4.5, 5 and 6; `docs/4.SystemDesign.md` Database deployment modes and section 7.1.
   - **Requirements addressed:** Reproducible local migrations, local PostgreSQL only when selected, durable records and shared setup/deployment reconciliation.
   - **Dependencies:** Clean repository; no production credentials or canonical operator database.
   - **Implementation approach:** Add a disposable Compose-backed integration fixture using isolated project names, credentials and volumes. Apply `MIGRATIONS` twice through the existing runners, seed a row before reconciliation and never use or reset an operator database. Fix shared code only where real execution exposes a defect. Keep the current migration runner and Compose definitions rather than adding a second migration system.
   - **Validation:** Real first migration, second-run and service-replacement integration tests, followed by `npm test`, `npm run lint` and `npm run build`. CI must execute the integration tests rather than skip them.
   - **Exit criteria:** Every current migration applies on an empty real database; a second run applies none; migration history is accurate; seeded data survives reconciliation and local service replacement; all required checks pass.

#### Implementation Subitems (Planner TODO M1-P1-T1)

##### M1-P1-T1.1: Disposable local PostgreSQL integration harness

Status: Complete
Dependencies: None
Acceptance Criteria:
- A disposable local PostgreSQL fixture uses an isolated Compose project, credentials, and volume.
- The fixture can be started and stopped without touching operator data.
Commit: `a4bdae8` (later fixes `ce6b575`, `4307745`, `3065803`, `8428372`, `7d516ba`)
Validation: Local PostgreSQL integration suite passes locally and in CI run `43412697061`

##### M1-P1-T1.2: Real local migration idempotency tests

Status: Complete
Dependencies: M1-P1-T1.1
Acceptance Criteria:
- First run applies every migration in `MIGRATIONS`.
- Second run applies none and leaves migration_history unchanged.
Commit: `3409fd4`
Validation: `local-migrations.test.ts` first-run and second-run assertions pass

##### M1-P1-T1.3: Real local reconciliation and persistence tests

Status: Complete
Dependencies: M1-P1-T1.2
Acceptance Criteria:
- A seeded row survives `reconcileInfrastructure`.
- Replacing the local PostgreSQL service preserves data and migration_history.
Commit: `347b2e5` (and `65a5ef4`)
Validation: `local-persistence.test.ts` and `persistence-stores.test.ts` pass

2. **Prove external PostgreSQL selection and fail-safe behavior**
   - **Priority:** P1.
   - **Objective:** Verify the operator-supplied database path against a separate real server connection and prove that no local writable database is provisioned or selected on failure.
   - **Scope:** `src/database.ts`, `src/setup.ts`, `src/app/provisioning.ts`, `src/app/reconcile.ts`, `src/app/dashboardStore.ts`, infrastructure/Compose configuration and integration tests.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 3 and exits 1, 2 and 4; `docs/5.Setup.md` section 4 Database selection and section 4.2; `docs/4.SystemDesign.md` Database deployment modes; `docs/2.Features.md` section 9.2.
   - **Requirements addressed:** Connection, version, privilege, migration and declared backup-capability validation before changes; one shared schema/migration system; fail-safe behavior after outage.
   - **Dependencies:** Phase 1 task 1 and disposable external PostgreSQL connectivity.
   - **Implementation approach:** Use a separately addressed disposable PostgreSQL service as the external connection. Run existing validation and migration paths, verify the `local-db` service is not provisioned, then make the connection unavailable and assert degraded readiness and unchanged configuration. Keep credentials in the existing secret mechanism and out of logs. Add no reconnect-to-local path.
   - **Validation:** Successful external migration/reconciliation and repeat run; failed-connection setup makes no machine changes; outage test never writes to another database; CI executes both success and failure cases.
   - **Exit criteria:** External mode uses only the supplied database, `local-db` remains absent, schema matches local mode, repeated deployment preserves records and secrets, and database loss produces explicit failure without fallback.

#### Implementation Subitems (Planner TODO M1-P1-T2)

##### M1-P1-T2.1: Disposable external PostgreSQL fixture and migration tests

Status: Complete
Dependencies: M1-P1-T1.3
Acceptance Criteria:
- A separately addressed disposable PostgreSQL service is used as the external connection.
- `runSetupMigrations` connects, validates, and applies all migrations.
- A second run applies none.
Commit: `3aa9cac`
Validation: `external-postgres-migrations.test.ts` passes

##### M1-P1-T2.2: External mode fail-safe and outage tests

Status: Complete
Dependencies: M1-P1-T2.1
Acceptance Criteria:
- Missing or invalid external connection makes no machine changes.
- `local-db` is not provisioned in external mode.
- Outage reports degraded readiness without fallback.
Commit: `c13d4e0` (and `66a0786`)
Validation: `external-postgres-fail-safe.test.ts` passes

**Phase exit criteria:**

- Both modes run real migrations reproducibly through shared code.
- External database loss fails explicitly without switching authority.
- CI executes the real database integration matrix.

### Phase 2: Authenticated Controller Boundary

**Objective:** Make deployed owner, worker and integration authentication real and protect every canonical-data route.

**Expected outcome:** Secure owner dashboard sessions, service identities, authorized requests, validated inputs and attributable errors and logs.

**Dependencies:** Phase 1 real migration fixture.

**Tasks:**

3. **Wire production identity and owner dashboard authentication**
   - **Priority:** P0 because the current runtime has no effective owner authentication gate for canonical dashboard data.
   - **Objective:** Turn the existing bearer authenticator into running owner, worker and integration authentication and add the documented application-level owner dashboard gate.
   - **Scope:** `src/app/auth.ts`, `src/app/api.ts`, `src/secrets.ts`, `src/setup.ts`, `src/provision.ts`, configuration examples, Compose/Docker runtime wiring, `dashboard/app/api/[...path]/route.ts` and minimal session persistence, routes and tests.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 4 and exit 9; `docs/4.SystemDesign.md` sections 4.1 and 8 and Network boundary; `docs/5.Setup.md` sections 4.3, 4.6 and 9; `docs/2.Features.md` section 7.2.
   - **Requirements addressed:** Authenticated owner, worker and integration requests; application-enforced dashboard authentication; secure sessions and credentials managed through the existing secret mechanism.
   - **Dependencies:** Phase 1 real migration harness for the session migration.
   - **Implementation approach:** Reuse `createAuthenticator` and existing generated-secret storage for server-side bearer identities and require explicit production authentication configuration. Add only the owner login/session behavior required by the dashboard, using opaque expiring sessions in PostgreSQL and HttpOnly SameSite cookies, Secure on HTTPS. The Next proxy may attach backend credentials only after validating the session. Do not expose backend tokens to browser code and do not add M2 executive or invited-user authorization.
   - **Validation:** Unit and running-Compose tests for owner login, logout and expiry plus every bearer role. Missing or invalid configuration must fail closed. Verify cookies and tokens do not leak into unauthorized responses, browser state or logs.
   - **Exit criteria:** The actual deployed dashboard requires a valid owner session; `/me` authenticates with configured owner credentials; worker and integration identities authenticate independently; no anonymous fallback identity exists.

4. **Enforce Controller authorization, validation and request context**
   - **Priority:** P0 because current canonical-data APIs are anonymously readable.
   - **Objective:** Apply one authenticated Controller boundary to existing routes without inventing M2 CRUD endpoints.
   - **Scope:** `src/app/api.ts`, `src/app/http.ts`, `src/app/logging.ts`, `src/app/auth.ts`, dashboard proxy/session routes and app, auth and dashboard tests.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 4 and 5 and exits 9 and 12; `docs/4.SystemDesign.md` sections 4.1, 8 and 9; `docs/5.Setup.md` section 9; `docs/1.PoC.md` section 6.1.
   - **Requirements addressed:** Protected canonical APIs, actor identity and request context, common error responses, request validation and actionable health/log diagnostics.
   - **Dependencies:** Phase 2 task 3.
   - **Implementation approach:** Centralize route authentication and role checks. Leave health and readiness public but non-sensitive, require owner access for current dashboard canonical reads and restrict service-only routes by role. Carry request ID plus actor ID and role into structured logs. Return stable public validation errors while retaining internal exception detail only in server logs. Validate content type, body size and JSON shape only for real M1 inputs such as session operations. Add no placeholder domain mutations.
   - **Validation:** Verify 401 for missing identity, 403 for insufficient role and success for a valid role. Test malformed or oversized input, common errors, sanitized logs and degraded readiness when PostgreSQL is unavailable. Next proxy tests must prove browser-supplied credentials are not trusted directly.
   - **Exit criteria:** No existing canonical-data API can be read anonymously; every state-changing M1 route validates actor and input; errors expose no secrets or internal stack details; logs and health identify startup and database failures.

**Phase exit criteria:**

- Valid actors succeed while anonymous and wrong-role requests fail closed.
- Owner sessions and backend credentials remain protected.
- Existing APIs use common authorization, validation, error and request-context behavior.

### Phase 3: Durable Audit and Outbox Proof

**Objective:** Demonstrate transactional state, attribution and retryable background delivery on real PostgreSQL.

**Expected outcome:** Atomic state, audit and outbox commits, safe rollback and workers that do not strand failed or interrupted deliveries.

**Dependencies:** Phase 1 database harness and Phase 2 actor context.

**Tasks:**

5. **Prove atomic state, audit and outbox persistence**
   - **Priority:** P1.
   - **Objective:** Verify the M1 transaction guarantee with actual PostgreSQL commit and rollback behavior.
   - **Scope:** `src/app/migrations.ts` / `withTransaction`, `src/app/audit.ts`, `src/app/outbox.ts`, `src/app/persistence.ts` and real-database tests.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 6 and 7 and exit 10; `docs/4.SystemDesign.md` section 4, section 7.2 and section 8; `docs/1.PoC.md` sections 6 and 13.5.
   - **Requirements addressed:** Actor, action, target, timestamp and change reference persisted atomically with the originating state and outbox intent.
   - **Dependencies:** Phase 1 and the Phase 2 actor-attribution contract.
   - **Implementation approach:** Use the existing `withTransaction` helper and both PostgreSQL stores on the same transactional client. Model the originating state write with a test-only fixture table rather than adding an unrequested Controller mutation API. Inject faults after each write and verify rollback, then commit and inspect all records. Do not add M2 domain-specific audit events.
   - **Validation:** Real PostgreSQL commit and rollback tests, including rollback after each simulated failure point, while retaining existing unit regression coverage.
   - **Exit criteria:** On success, one state row, one fully attributed audit row and one pending outbox row commit together; on any injected failure, none of the three becomes visible.

6. **Harden and verify outbox claiming, retry and worker interruption**
   - **Priority:** P1.
   - **Objective:** Prevent duplicate concurrent valid claims and permanently stranded outbox items.
   - **Scope:** `src/app/outbox.ts`, `src/app/persistence.ts`, `src/app/worker.ts`, outbox migrations and real-database worker tests.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 7 and exit 11; `docs/4.SystemDesign.md` sections 7.2 and 9; `docs/1.PoC.md` section 13.5.
   - **Requirements addressed:** Pending-item claims, attempt and outcome recording, failed-delivery retry and durable worker behavior.
   - **Dependencies:** Phase 3 task 5.
   - **Implementation approach:** Exercise two real database clients and the existing worker. Fix root causes in the shared store and worker only. Add the smallest claimed timestamp and reclaim behavior needed for interrupted work and prevent overlapping `processOutbox` ticks. Retain at-least-once delivery and make consumer idempotency explicit rather than claiming exactly-once external delivery. Do not add M3 task leases or dispatch policy.
   - **Validation:** Concurrent consumers receive only one active claim for an item; handler failure increments attempts and schedules a visible retry; simulated interruption returns claimed work to processing; subsequent success records the delivered outcome; logs contain item ID, topic and outcome without payload secrets.
   - **Exit criteria:** No item is doubly claimed concurrently or stuck after worker failure; retries occur after backoff with attempts and errors retained; delivered items remain completed after restart.

**Phase exit criteria:**

- Real PostgreSQL proves atomic commit and rollback.
- Retry, concurrent claim and worker interruption behavior passes.
- No M3 task-claim or dispatch functionality has been introduced.

### Phase 4: CI/CD and Milestone Acceptance

**Objective:** Turn the currently failing workflow-only deployment into a real, finite release to an existing environment and prove M1 exits.

**Expected outcome:** A commit-versioned application image, shared non-destructive reconciliation and two-release persistence evidence.

**Dependencies:** Phases 1–3 and a provisioned development target.

**Tasks:**

7. **Produce a versioned production application artifact in CI**
   - **Priority:** P1.
   - **Objective:** Build an immutable application/worker release rather than only compiling source in a disposable runner.
   - **Scope:** `Dockerfile`, Compose image settings, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` build handoff and artifact validation.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 8 and exit 5; `docs/5.Setup.md` section 7; `docs/4.SystemDesign.md` Repository and deployment lifecycle and section 10.
   - **Requirements addressed:** Install, lint, type, test and build checks gate the pipeline; a versioned production artifact is built from the same revision.
   - **Dependencies:** Phase 3 code stabilization.
   - **Implementation approach:** Build the existing Dockerfile after required checks, tag and label the single image used by app and worker with the full commit SHA, and record its digest. Transfer that exact image to the deployment job with `docker save` and `docker load` over the protected deployment connection, avoiding a new registry dependency. Preserve required CI gates and ensure Deploy runs only after the artifact succeeds. Do not deploy a floating `latest` image.
   - **Validation:** Required failures still block CI; CI produces the expected SHA-tagged image; the deployed image digest matches the CI-built artifact; workflow ordering prevents deployment without a successful artifact.
   - **Exit criteria:** CI lint, test and build succeed and emit a retrievable immutable image and digest for the same commit, consumed by Deploy.

8. **Deploy through shared reconciliation to the existing development environment**
   - **Priority:** P0 because Deploy run `43371456078` produced no jobs and `scripts/deploy.sh` targets runner-local processes with an indefinite `wait`.
   - **Objective:** Replace runner-local process startup with a finite deployment of the versioned artifact on the provisioned target using the same Compose and reconciliation behavior as setup.
   - **Scope:** `scripts/deploy.sh`, `src/app/reconcile.ts`, shared provisioning functions, Compose profiles and environment, `.github/workflows/deploy.yml` and deployment/readiness tests.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 scope 9 and 10 and exits 5–8; `docs/5.Setup.md` sections 5, 6 and 7; `docs/4.SystemDesign.md` Repository and deployment lifecycle.
   - **Requirements addressed:** Existing-environment deployment only, required migrations and service changes, no initial setup, no replacement of configuration, secrets or data, and shared infrastructure definitions.
   - **Dependencies:** Phase 4 task 7; operator-provided development host, protected SSH credential, existing deployment/config paths and registry-free image-transfer access.
   - **Implementation approach:** Use an explicit non-secret deployment-enabled variable for workflow gating and validate required protected SSH and configuration inputs inside the script. Check out and load the exact release on the existing host. Have deployment call the same existing migration and service-reconciliation functions used by setup in existing-install mode. Converge only Compose app and worker services, plus `local-db` when that installation already selects it. Run readiness checks and exit. Do not invoke `runSetup`, generate replacement secrets, recreate volumes or leave background jobs on the CI runner.
   - **Validation:** Dry-run and failure tests prove missing target configuration stops before changes. A real development deployment creates finite app/worker jobs, applies expected migrations, never calls setup and reports health and image digest. Deploy must create observable jobs rather than failing during workflow evaluation.
   - **Exit criteria:** One CI-triggered release updates app and worker on the existing host with the exact CI image, uses repository Compose and shared reconciliation, passes health checks and leaves configuration, secrets and persistent data untouched.

9. **Run two-release persistence and complete M1 acceptance**
   - **Priority:** P1.
   - **Objective:** Demonstrate every M1 exit criterion on the integrated result and close evidence gaps without advancing to M2 automatically.
   - **Scope:** Disposable local and external integration environments, the provisioned development host, test/CI acceptance coverage and only documentation whose actual commands or behavior changed.
   - **Documentation:** `docs/6.RoadMap.md` Milestone 1 Deliverables and Exit criteria; `docs/5.Setup.md` sections 5–8; `docs/4.SystemDesign.md` Repository and deployment lifecycle and sections 7–9; `docs/1.PoC.md` section 13.1.
   - **Requirements addressed:** All M1 roadmap exit criteria, especially persistence across releases and shared non-destructive deployment behavior.
   - **Dependencies:** Phase 4 task 8 and accessible real development and external test environments.
   - **Implementation approach:** Install release A, seed canonical and attachment-like persistent fixtures and capture protected-file checksums. Deploy release B with the actual migrations introduced in Phases 2–3, then repeat release B. Compare records, configuration and secret checksums and persistent-file contents before and after. Re-run authenticated API, owner dashboard, audit/outbox, health/logging and dependency-failure checks and record actual run IDs and results. Do not synthesize evidence for unavailable external targets.
   - **Validation:** `npm test`, `npm run lint` and `npm run build`; green CI lint/test/build; successful Deploy for release B and its repeat; real PostgreSQL integration suites green in both modes; explicit checklist evidence for every M1 exit criterion.
   - **Exit criteria:** Both releases deploy through CI/CD; the second and repeated releases apply only required changes while preserving every seeded record, configuration file, secret and persistent file; all authenticated, atomicity, outbox and health checks pass; unresolved gaps are recorded instead of marking M1 complete. Stop after the M1 completion recommendation.

**Phase exit criteria:**

- CI and Deploy complete with the same immutable artifact.
- Two releases preserve persistent state and require no initial setup.
- The complete M1 checklist has real evidence.

## Milestone Exit Criteria

1. Database migrations apply reproducibly in local and external PostgreSQL modes.
2. External mode provisions no second local application database.
3. Local PostgreSQL is provisioned as the default only when no external connection is selected.
4. Database unavailability never switches to another writable database.
5. App and worker pass the configured CI lint, tests and build validation.
6. CI/CD deploys the development environment without rerunning initial setup.
7. A second deployment preserves database records, configuration, secrets and persistent files while applying required changes.
8. Setup and CI/CD use the same infrastructure definitions and reconciliation behavior.
9. Authenticated protected requests succeed while unauthenticated requests are rejected.
10. A database write and its audit or outbox record commit atomically.
11. Pending outbox work is processed and failed delivery remains retryable.
12. Logs and health endpoints expose enough information to diagnose startup and dependency failures.

## Dependencies and Blockers

### Development environment

Phases 1–3 can proceed using disposable local test resources. Final deployment verification requires the existing development host, protected SSH credential and existing deployment and configuration paths. Lack of those inputs blocks final acceptance evidence, not local Phase 1 work.

### External PostgreSQL test target

Phase 1 needs a separately addressed disposable PostgreSQL service. Credentials must remain protected and unavailable external targets must be recorded as unresolved rather than assumed correct.

### Current deployment

Deploy runs `43371456078`, `43412576484` and `43412695466` failed before creating jobs. This is an M1 blocker, not a reason to skip to M2.

### Explicitly excluded

- M2 organizational records, channel registry and templates, conversation orchestration, work intake, change records, owner approval workflows and document editing.
- M3 coordination, task leases and dispatch policy.
- M4 runtime execution and workspace isolation.
- Notion, Slack and Grafana adapter implementation.
- New registries, infrastructure abstractions or duplicate migration/deployment systems.

## Documentation References

- `docs/1.PoC.md`: sections 4, 6, 7, 8.1, 13.1 and 13.5 define authority, Controller ownership and architecture behavior.
- `docs/2.Features.md`: sections 7 and 9 define Controller APIs, persistence and operational expectations.
- `docs/3.Workflows.md`: sections 1 and 18 were reviewed for system boundaries; full business workflows remain future-milestone work.
- `docs/4.SystemDesign.md`: Database deployment modes, Repository and deployment lifecycle, Network boundary and sections 4 and 7–10 define architecture, persistence, security and deployment constraints.
- `docs/5.Setup.md`: sections 3–9 define configuration, database selection, owner access, secrets, non-destructive deployment and consistency requirements.
- `docs/6.RoadMap.md`: Milestone 1 scope, deliverables and exit criteria determine the active sequence and completion boundary.

## Workflow Tracking

The persistent implementation tracker is `.hermes/memories/PROGRESS.md`.

The active plan is `.hermes/memories/PLANS.md`.

The Lead coordination state is `.hermes/memories/WORKFLOW.md`.

Do not use Hermes `todo_list` as the canonical project tracker. The repository files are the shared records across independent agent sessions.

This plan contains one active milestone, Milestone 1: Ouro Foundation.

Some legacy implementation-subitem details are retained inside this plan from the earlier planning cycle. Preserve that historical context. For new planning, keep implementation subitems in `PROGRESS.md`; do not add new implementation subitems to `PLANS.md`.

## Current Execution Guidance

This file is the active plan for **Milestone 1: Ouro Foundation**. It is the only milestone that should be present in `PLANS.md`.

`PROGRESS.md` currently records:

- Phase 1: Real PostgreSQL Correctness, checked complete.
- Phase 2: Authenticated Controller Boundary, checked complete.
- Phase 3: Durable Audit and Outbox Proof, pending and expected to be next.
- Phase 4: CI/CD and Milestone Acceptance, pending.

These are recorded tracker states, not live verification.

Before assigning Phase 3, Lead must reconcile:

1. Current branch and working tree.
2. Whether Phase 1 and Phase 2 changes are actually present in the current integration history.
3. Whether the Phase 2 branch and commits recorded above were reviewed and merged.
4. Whether the `refactor/orm_and_express` branch mentioned in `PROGRESS.md` has been merged, remains active, or changes the M1 implementation baseline.
5. Whether the current code still matches the assumptions and file paths in this plan.
6. Whether all prerequisites for Phase 3 are available.
7. Whether documented owner approval gates require additional authorization.

Do not restart Phase 2 solely because the old planning snapshot says it was awaiting implementation authorization. The current progress tracker records Phase 2 as complete. Verify actual repository evidence and resolve the discrepancy before proceeding.

Once the state is reconciled, Lead may direct Engineer to the next eligible task in this active M1 plan, subject to documented owner approval gates.

Do not plan or start M2 while M1 remains active. Do not treat early M2 schema or dashboard work as approval to implement M2.

**Next expected work, subject to state reconciliation:** Phase 3, Durable Audit and Outbox Proof.

**Current known risks to revalidate:** deployment workflow failures, authentication behavior, external PostgreSQL test availability, and the status of the cross-cutting ORM/Express refactor.

