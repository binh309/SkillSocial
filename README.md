# Dance Skill System (IT4409)

This repository contains three applications:

- `backend/`: reused NestJS/PostgreSQL course and post server.
- `frontend/`: web client (created in C4).
- `ai-service/`: FastAPI pose analysis worker with mock and real modes.

The normal development configuration runs everything on the Windows 11 laptop
with `AI_MODE=mock`. Google Colab is used to validate the real GPU pipeline; the
same AI service can later be cloned to a friend's local GPU computer.

## Quick Start (Windows One-Command Setup & Start)

```powershell
# 1. Setup (Real GPU mode by default; pass -Mode mock for CPU-only, -SeedDemo for demo accounts)
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1 -Mode real -SeedDemo

# 2. Start AI Service, Backend (production build), and Frontend in dependency order
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -Mode real

# 3. Verify health or stop tracked services
powershell -NoProfile -ExecutionPolicy Bypass -File .\health-check.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1
```

## Prerequisites

- Git
- Node.js 22 LTS (22.13 or newer)
- PostgreSQL 16 or newer
- Python 3.10-3.12 for the AI service

Docker is optional. The current development computer already has PostgreSQL 16
installed as a Windows service, so Docker is not required.

## 1. Prepare PostgreSQL

Connect with your PostgreSQL administrator account and create a development
role/database. Choose your own password and use the same value in
`backend/.env`:

```sql
CREATE ROLE dance_skill WITH LOGIN PASSWORD 'your-local-password';
CREATE DATABASE dance_skill OWNER dance_skill;
```

## 2. Run the backend

```powershell
cd backend
Copy-Item .env.example .env
# Edit DATABASE_URL in .env before continuing.
npm ci
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

> **Development vs. Production Startup:** `npm run start:dev` runs `nest start --watch` for local development without blocking on `lint:check` (run `npm run lint:check` explicitly during verification). For production/compiled startup, run `npm run build` followed by `npm run start:prod` (`node dist/src/main`).

Uploaded videos and images are stored under `backend/storage/media/` in local
development. The directory is ignored by Git. Cloudinary and the inherited
remote media server are optional adapters and are not required for the MVP.

The inherited API currently uses `http://127.0.0.1:3000/it4788`. The prefix is
kept temporarily for compatibility and will be handled deliberately during the
frontend integration.

Development accounts created by the idempotent seed:

| Role | Phone | Password |
| --- | --- | --- |
| System Admin (`ADMIN`) | `0900000099` | `Dance123` |
| Teacher (`GV`) | `0900000001` | `Dance123` |
| Student (`HV`) | `0900000002` | `Dance123` |

> **Security notice:** `Dance123` is **development / demo seed data only** (generated deterministically by `backend/prisma/seed.js`) and must never be used in a production deployment.

## 3. Run the AI service in mock mode

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Verify it from another terminal:

```powershell
curl.exe http://127.0.0.1:8000/v1/health
```

## 4. Run the frontend

Keep the backend and AI service running, then open a third PowerShell window:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. The login screen includes the seeded teacher and
student accounts. Teachers can upload a one- or two-view reference; students
can select it, upload a performance, follow AI progress, retry a failed grading
job, and open the stored HTML/ZIP report.

Set `VITE_API_BASE_URL` only when the backend is not available at the default
`http://127.0.0.1:3000/it4788` address. See `frontend/.env.example`.

## 5. Verify backend-to-AI integration

Keep the mock AI service running, then open another PowerShell window:

```powershell
cd backend
$env:RUN_MOCK_AI_INTEGRATION='true'
npm run test:ai-integration
```

This creates temporary teacher/student posts, runs the frozen reference and
grading job flow, verifies the stored score and structured feedback, then
removes the temporary database posts. AI artifacts are backend-owned under
`backend/storage/ai-artifacts/` and are ignored by Git.

## Verification

```powershell
cd backend
npm run prisma:generate
npm run build
npm run lint:check
npm test -- --runInBand
npm run test:e2e
```

> `npm run test:e2e` runs the isolated RBAC, IDOR, and notifications E2E suites against `DATABASE_URL_TEST` (for example, `?schema=dance_skill_test`); a hard guard aborts immediately if `DATABASE_URL_TEST` is missing or points to the development schema.

```powershell
cd ai-service
.\.venv\Scripts\python.exe -m pytest -v
```

```powershell
cd frontend
npm run build
```

## Known Limitations (IT4409 Local/LAN Scope)

- **UUID-scoped public video stream URLs:** `/it4788/videos/:id/stream` and `/it4788/videos/:id/download` are unauthenticated because HTML5 `<video src>` elements cannot attach custom auth headers; access relies on unguessable UUID filenames with strict regex path validation.
- **Non-expiring session tokens:** Active login tokens (`users.token`) are opaque random UUIDs that rotate on re-login or logout (and are invalidated during security migrations), without an automatic idle TTL expiration.
- **Unthrottled login and verification endpoints:** `/it4788/login`, `/it4788/signup`, `/it4788/get_verify_code`, and `/it4788/check_verify_code` do not yet enforce server-side brute-force rate limiting in the local classroom deployment.

## License

Original source code in this repository is licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** — see [LICENSE](LICENSE). Third-party libraries, upstream repositories (`TCPFormer` MIT, `ultralytics` AGPL-3.0), and external pretrained checkpoints (`TCPFormer_h36m_81_405.pth.tr` / Human3.6M unresolved redistribution rights) remain under their respective upstream terms; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Verification & Compatibility Status

See [docs/verification/](docs/verification/) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for sanitized reports and licensing notices.

### Verified
- **Backend Unit:** `409` tests passed, `3` skipped (`1` mock-AI integration suite + `2` Cloudinary tests).
- **Backend Database E2E:** `87` tests passed across `rbac`, `notifications`, and `business-rules` against isolated `dance_skill_test` schema.
- **Frontend Unit & Coverage:** `85` tests passed; all V8 coverage thresholds met (`src/utils/validation.ts` 100%, `src/components/**` 94.63% statements / 85.34% branches).
- **AI Service (Local):** `50` tests passed.
- **AI Service (Colab Standalone):** `48` standalone tests passed, `2` cross-repository `backend/prisma/seed-artifacts.js` tests deselected.
- **Real AI (Colab A100 Monocular):** Direct inference and FastAPI `TestClient` real-mode grading both produced score `71.4` (`229.35 MB` peak VRAM, no fallback).
- **Scoring Sanity Checks:** `100.0` for identical self-comparison (`0` mistakes); `51.4` for different motion.
- **Windows Mock Orchestration:** `start.ps1 -Mode mock`, `health-check.ps1 -ExpectedMode mock`, and `stop.ps1` passed live acceptance.

### Pending / Unverified
- Fresh-clone installation (`setup.ps1`) on a clean machine remains unverified.
- Windows full-stack Real GPU operation (`setup.ps1 -Mode real` / `start.ps1 -Mode real`) remains unverified.
- Dual-angle (`Left + Right`) Real AI inference accuracy remains unverified.

Architecture and contract details are in `ARCHITECTURE.md`, `API_CONTRACT.md`,
`DECISIONS.md`, and `BACKEND_AUDIT.md`.

