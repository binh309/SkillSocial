# Windows Deployment Acceptance Summary (Mock Mode)

**Scope:** Verified Windows orchestration scripts (`start.ps1`, `stop.ps1`, `health-check.ps1`) in `-Mode mock` against local PostgreSQL.

## Verified Behavior

- **Negative Safety Checks:**
  - `health-check.ps1 -ExpectedMode real` against running Mock services exited `1` with explicit mode-mismatch diagnostics.
  - `stop.ps1` refused to terminate an unverified process whose `processName` / `startTimeUtc` / `commandLine` did not match the repository (`exit 1`).
- **Live Lifecycle Acceptance:**
  - `start.ps1 -Mode mock` launched AI Service (`8000`), Backend (`3000`, `node dist/src/main`), and Frontend (`5173`, `vite preview`) in dependency order.
  - `health-check.ps1 -ExpectedMode mock` exited `0` (`PostgreSQL UP`, `AI mode=mock`, `Backend aiReachable=True mode=CONFIGURED_MOCK worker=IDLE`, `Frontend HTTP 200`).
  - Repeated `start.ps1 -Mode mock` refused (`exit 1`) without spawning duplicate processes.
  - `stop.ps1` terminated all verified project-owned processes while leaving PostgreSQL running; repeated `stop.ps1` exited `0` idempotently.
  - Restarting `start.ps1 -Mode mock` succeeded with existing database records preserved.

## Unverified Scope

- Fresh-clone `setup.ps1` execution in a clean environment remains unverified.
- Windows full-stack Real GPU operation (`setup.ps1 -Mode real` / `start.ps1 -Mode real`) remains unverified.
