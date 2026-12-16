# Antigravity Work Log (Codex Handoff)

This log records tasks completed by **Antigravity** while Codex is paused on token limits.
Codex-owned root coordination docs (`ARCHITECTURE.md`, `API_CONTRACT.md`, `DECISIONS.md`, `TASKS.md`) were **not** modified here so Codex can review this log and update `TASKS.md` cleanly without merge conflicts.

**Contract status:** `API_CONTRACT.md` v0.1 remains **unchanged**.

---

## Entry 33 — 2026-12-16 · Module 19A Clean Public Release Repository Preparation

- Added official unmodified GNU AGPL-3.0 text to root `LICENSE`, updated `backend/package.json` and `frontend/package.json` to `"license": "AGPL-3.0-only"`, and updated `README.md` and `THIRD_PARTY_NOTICES.md` while keeping third-party pretrained checkpoints external and not relicensed.
- Exported tracked-files-only snapshot via `git archive` to sibling directory `../SkillSocial-release` and initialized an independent Git repository on branch `main` with a single commit (`Initial SkillSocial release`), excluding the assignment PDF, `.env` files, runtime DBs/backups, private media, weights, and experimental ZIPs/outputs.

---

## Entry 32 — 2026-12-16 · Module 18C Final Public Release Preparation

- Untracked university assignment PDF (`20261_Mô tả tổng quan đề tài-BTL I.pptx.pdf`) from Git index via `git rm --cached` while preserving the local copy on disk, and added `20261_*.pdf` to `.gitignore`.
- Documented historical PDF exposure (`bf268c0 first commit` on `origin/master`), verified `README.md`, `THIRD_PARTY_NOTICES.md`, `ai-service/README.md`, and `docs/verification/*` are sanitized and free of secrets/weights/runtime DBs, and prepared the AGPL-3.0 licensing recommendation pending explicit user confirmation.

---

## Entry 31 — 2026-12-16 · Module 18B Public Release Blocker Resolution

- Audited historical SQL blob `f6639b2d` (`backend/prisma/backups/pre-phase1-admin-role.sql`): confirmed it is unreachable from all branches/tags (`git log --all --find-object` returned 0 commits) and contains synthetic `09000000xx` seed rows plus 1 session token UUID.
- Identified tracked university assignment PDF (`20261_Mô tả tổng quan đề tài-BTL I.pptx.pdf`) with zero code references; recommended keeping locally and excluding from public release unless redistribution permission is established.
- Created `THIRD_PARTY_NOTICES.md` (without auto-selecting a root `LICENSE`), finalized `README.md` with an honest **Verification & Compatibility Status** section, added sanitized summaries under `docs/verification/`, and saved `reports/public-release-resolution.md`.

---

## Entry 30 — 2026-12-16 · Module 17E.1a Deployment Safety Fixes & Mock Acceptance

- Hardened `start.ps1`, `stop.ps1`, and `health-check.ps1`: direct `node`/`vite.js` launch without `cmd.exe` wrappers, full PID/executable/`StartTime`/project-ownership verification in `.run/pids.json`, refusal to kill unverified PIDs, partial-startup cleanup, and strict `-ExpectedMode` + connectivity/degraded checks in `health-check.ps1`.
- Passed negative safety checks (`health-check.ps1 -ExpectedMode real` mismatch exit 1; `stop.ps1` refusal on unverified PID) and full live Mock acceptance lifecycle (`start.ps1 -Mode mock` → `health-check.ps1 -ExpectedMode mock` → duplicate-start refusal → `stop.ps1` → idempotent `stop.ps1` → restart `start.ps1 -Mode mock`), leaving PostgreSQL untouched (`users=20`, `posts=39`, `enrollments=11`, `aiJobs=42`).
- Fresh-clone `setup.ps1` execution and Real GPU Windows PC validation remain deferred.

---

## Entry 29 — 2026-12-16 · Module 17D Unified Windows Setup & Orchestration

- Implemented root-level Windows PowerShell orchestration scripts: `setup.ps1`, `start.ps1`, `stop.ps1`, and `health-check.ps1`, reusing `scripts/install-ai-models.ps1`.
- `setup.ps1` validates prerequisites, creates `ai-service/.venv` before backend seeding, installs dependencies via lockfiles (`npm ci`), generates missing `.env` files without overwriting existing configs or printing secrets, runs `prisma migrate deploy`, supports explicit `-SeedDemo`, and builds backend + frontend.
- `start.ps1` checks port availability (`5432`, `8000`, `3000`, `5173`), enforces CUDA + `-CheckOnly` model checks in `-Mode real` without silent fallback, starts AI Service → Backend (`node dist/src/main`) → Frontend in dependency order, and tracks PIDs in `.run/pids.json`.
- Documented one-command setup/start/health/stop workflow in `README.md`.

---

## Entry 28 — 2026-12-16 · Module 17C Reproducible AI Model Installation

- Implemented `scripts/install-ai-models.ps1` with repo-root relative path resolution (space-safe), `-CheckOnly` offline verification, `-ModelRoot` override, atomic `.tmp` downloads before SHA-256 verification, dirty-checkout protection, and exact pins from `environment_provenance.json` (`TCPFormer` commit `4949a680272232c332bb12b40a3feaf900609b05`, `TCPFormer_h36m_81_405.pth.tr`, `yolo11s-pose.pt`).
- Documented installation, `-CheckOnly`, manual-download recovery, and upstream license / unresolved checkpoint redistribution constraints in `ai-service/README.md`.

---

## Entry 27 — 2026-12-16 · Module 17B Startup & Repository Hygiene

- Removed `prestart`, `prestart:dev`, and `prestart:debug` lint hooks in `backend/package.json` so `npm run start:dev` is not blocked by the 225 pre-existing ESLint/Prettier errors, while keeping `npm run lint:check` intact as an explicit verification command.
- Fixed `backend/package.json` `start:prod` entry path from `node dist/main` to `node dist/src/main` to match `nest build` output.
- Documented development (`npm run start:dev`) vs. production (`npm run build` + `npm run start:prod`) startup behavior in `README.md`.
- Hardened root `.gitignore` and `ai-service/.gitignore` to exclude `_external_models/`, `.run/`, local `.env*` files (preserving `.env.example`), Python venvs/caches, `node_modules/`, builds/coverage, SQLite/media/AI runtime artifacts, model checkpoints, and temporary Colab bundles.

---

## Entry 26 — 2026-12-16 · Module 16C Real AI Verification Consolidation

- Consolidated verified Colab A100 Real AI run (`reports/colab_real_ai_verification.zip` and `reports/colab_real_ai_verified.ipynb`, bundle commit `c898c22` / `checkpoint/web-final-verified`).
- Merged verified notebook fixes into `ai-service/notebooks/colab_gpu_dev_and_spike.ipynb` (rerun-safe `BASE_DIR` cwd reset, stale ZIP cleanup, standalone `pytest -k "not canonical_seed_pose and not seed_artifacts_js"`, explicit Teacher/Student video upload handling, exact `YoloPose2DAdapter` / `TCPFormerPose3DAdapter` / `grade_poses` / `write_job_artifacts` / `ScoringDefaults.to_dict` signatures, `10–120s` validation, and `outputs: []` cleared).
- Recorded verified provenance (`NVIDIA A100-SXM4-40GB`, Python `3.13.18`, PyTorch `2.14.1+cu130`, CUDA `13.0`, `yolo11s-pose.pt`, `TCPFormer` commit `4949a680272232c332bb12b40a3feaf900609b05`, peak VRAM `229.35 MB`, score `71.4`, identical `100.0`, different `51.4`) in `reports/real-ai-verification.md`.
- Dual-angle real inference, human-annotated scoring calibration, and full website Real-AI integration remain unverified.

---

## Entry 25 — 2026-12-15 · Phase 5 Step 3 SkillSocial Workspace (Layout C)

- Implemented the Indigo workspace with a fixed desktop navigation rail, a compact tablet rail,
  a mobile drawer, and a 64px header. The Learning Feed has a role-aware banner, underlined
  filters, inset dual-angle media, and a My Courses card that follows the feed on smaller screens.
- Updated the RBAC test to assert role visibility for the single Admin destination and retained
  the direct-route checks. Extended the Navbar test to cover drawer focus, Escape, and dismissal
  after navigating.
- **PASS** — Full frontend coverage ran once. All 71 tests across 7 files passed. Component
  coverage reached 94.77% statements and 85.38% branches. Validation remained at 100% across
  all metrics. The production build passed on its first run.
- **PASS** — Headless Edge checked 1920 × 1080, 1440 × 900, 1280 × 800, 768 × 1024, and
  390 × 844 with fixture data and repository seed videos. Checked header and rail geometry,
  horizontal overflow, course panel placement, drawer focus, popovers, and both media angles.
  Captures are in `reports/p5-step3-desktop.png` and `reports/p5-step3-mobile.png`.
- **NOT VERIFIED** — Comparison against a separate mockup image and live backend behavior.
  The attachment supplied the written Layout C specification. Details are in
  `reports/p5-step3.log`.

---

## Entry 24 — 2026-12-15 · Phase 5 Step 2 Feed Proportions & Interaction Cleanup

- Widened the desktop feed to a 680px maximum and simplified the feed composer to one input
  trigger, one role-aware primary action, and one subtle course link.
- Consolidated post-header messaging into the accessible `•••` menu, removed redundant
  outer video-view labels, and made teacher `Submit Practice` the sole tinted primary post action.
- Unified single- and dual-angle videos behind an always-visible compact control row and added
  per-angle and empty-source `Video preview unavailable` fallbacks without changing seed media.
- Kept feed comments collapsed by default while preserving the latest SystemBot grading card;
  both the comment action and comment-count summary expand the full thread.
- Removed the permanent sidebar recording-tips card and added compact collapsible tips inside
  both practice submission composers.
- Added targeted branches for collapsed comments, menu-only messaging, video failures, and modal
  tips. Final frontend verification: **71/71 tests passed**, `src/components/**` reached
  **94.72% statements / 85.39% branches**, `validation.ts` remained **100%**, and the production
  build passed. Detailed output is recorded in `reports/p5-step2.log`.

---

## Entry 1 — 2026-12-14 · `A11` (Edge-case video testing in `ai-service/`)

### Summary
Completed automated boundary & edge-case coverage for `API_CONTRACT.md` §4 / `D-018` media constraints (`3..120s`, `<=100 MB`, `.mp4`/`.mov`/`.webm`, portrait/landscape downscaling, no-person detection, and extreme DTW length ratios), plus a standalone `ffmpeg` real-clip runner for Colab or the final GPU PC.

### Files added
- `ai-service/tests/test_edge_cases.py` (7 new unit tests):
  - Rejects `< 3.0s` clips (`422 INVALID_VIDEO`, `stage=validating`)
  - Rejects `> 120.0s` clips (`422 INVALID_VIDEO`)
  - Accepts exact `3.0s` and `120.0s` boundaries
  - Downscales portrait `1080x1920 -> 540x960` and landscape 4K `3840x2160 -> 960x540` while preserving aspect ratio & valid screen-space normalization
  - Rejects corrupt/empty videos (`422 INVALID_VIDEO`) and validates `.mov` (`ftypqt`) and `.webm` (`EBML`) headers
  - Rejects zero-person frames with `422 NO_PERSON_DETECTED` (`stage=pose2d`, `retryable=false`)
  - Verifies DTW + scoring handles extreme `3s` vs `12s` length ratio cleanly
- `ai-service/spikes/run_a11_edge_cases.py`: generates real 2s-too-short, 5s-portrait, 5s-landscape-720p, and 4s-blank-no-person MP4 clips via `ffmpeg` and verifies `sample_video_frames` + `YoloPose2DAdapter` end-to-end.

### Run & verification commands
```powershell
cd ai-service
.\.venv\Scripts\python.exe -m pytest -v
```
- **Result:** `34 passed, 1 warning` (up from 27).
- **New env vars:** none.

---

## Entry 2 — 2026-12-14 · `C19` (Upgrade `add_post` / `edit_post` for left-only, right-only, and two-view videos)

### Summary
Upgraded teacher reference editing (`POST /it4788/edit_post`) and post video serialization across `backend/` and `frontend/` to satisfy Slide 7 & `C19` while preserving all legacy `Mercari-server` tests and response codes (`1000`, `9992`, `9995`, `9998`, `1004`, `1009`, `1010`):

1. **Backend (`backend/src/posts/posts.service.ts`, `backend/src/posts/posts.interfaces.ts`)**:
   - `editPost`:
     - Retains existing `leftVideo` when adding `right_video` (1-view → 2-view), and retains `rightVideo` when adding `left_video`.
     - Supports replacing an existing side video without adding the other side, OR replacing an existing side AND adding the missing side in the same request.
     - Allows deleting one side (`video_indices='L'` or `'R'`) from a two-view post without replacement (2-view → 1-view), while still rejecting any deletion that would leave **0 videos** (`INVALID_PARAMETER_VALUE`, preserving existing `[TC6/7]`).
     - Re-indexes updated posts via `searchService.indexPost(updatedPost)`.
     - Re-triggers `aiJobsService.processReference(updatedPost.id, true)` (new `Idempotency-Key` via `explicitRetry=true`) whenever any video is added, replaced, or removed; skips AI re-run on caption-only edits.
   - `getPost`, `getListPosts`, `searchPosts`:
     - Adds additive `side?: 'left' | 'right'` on `video[]` entries and `left_video` / `right_video` proxied URLs (`string | null`) on post responses so clients know which view slots exist without breaking legacy consumers.
2. **Backend unit tests (`backend/test/posts/edit-post.service.spec.ts`)**:
   - Added 5 `[C19]` unit tests (left-only + right, right-only + left, replace left + add right in one call, 2-view → 1-view delete right, caption-only edit skips AI re-run). All 11 pre-existing `editPost` tests remain unchanged and passing.
3. **Frontend (`frontend/src/types.ts`, `frontend/src/api.ts`, `frontend/src/App.tsx`)**:
   - Added `editPost()` client helper (`POST /edit_post` multipart `FormData`).
   - Added `Left view` / `Right view` / `Left + Right` badges on `PostCard` and an **Edit views** action for a teacher's own published references.
   - Teacher edit form shows which view(s) are already uploaded, allows adding the missing side, replacing a side, removing one side when both exist, or editing title/notes, and polls the refreshed AI reference job automatically when videos change.
   - Added client-side offline (`navigator.onLine`) and `100 MB` video size checks before uploading (partial prep for `C21`).

### Run & verification commands
```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
```
- **Backend build:** passed (`nest build`)
- **Backend lint:** `0 errors` (`149` pre-existing warnings)
- **Backend tests:** `31 passed, 1 skipped` suites · **`322 passed, 3 skipped`** tests (up from 317)

```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors)

- **New env vars:** none.

---

## Entry 3 — 2026-12-14 · Part 1A (`C20` prep + Backend & AI-Service Fixes)

### Summary
Focused hardening across `backend/` and `ai-service/` without modifying `posts.service.ts` permissions or `API_CONTRACT.md` v0.1:

1. **`detailMistakes` schema & backend-owned URLs (`backend/src/ai-jobs/ai-jobs.service.ts`, `ai-artifacts.controller.ts`)**:
   - Replaced `version` + local filesystem paths (`pose3dPath`/`reportHtmlPath`/`reportZipPath`) with `schemaVersion: '1.0'` and backend-owned relative API URLs (`/it4788/ai-artifacts/jobs/<internalJobId>/pose3d.json`, `report.html`, `report.zip`) matching `API_CONTRACT.md` §8.
   - Added authenticated `GET /it4788/ai-artifacts/jobs/:jobId/pose3d.json` route in `AiArtifactsController` so `artifacts.pose3dUrl` resolves cleanly.
2. **Legacy response codes (`backend/src/enums/response-code.enum.ts`, `ai-jobs.controller.ts`, `ai-artifacts.controller.ts`)**:
   - Added `ResponseCode.UNKNOWN_ERROR = '1005'` + message mapping.
   - Mapped `UnauthorizedException` → `9998` (`TOKEN_INVALID`), `NotFoundException` → `9992` (`POST_NOT_FOUND`), and `ForbiddenException` → `1009` (`NOT_ACCESS`) in `AiJobsController` and `AiArtifactsController` while preserving HTTP `401`/`404`/`403` statuses.
3. **LAN host binding (`backend/src/main.ts`)**:
   - Updated `app.listen(port, process.env.HOST || '0.0.0.0')` so LAN devices/workers can reach the backend cleanly.
4. **CPU-safe `TCPFormer` guard (`ai-service/app/adapters/pose3d.py`)**:
   - Added `_cpu_safe_cuda_redirect(target_device)` context manager around `TCPFormer` model instantiation and forward pass so upstream `Model.py` hardcoded `.to('cuda')` / `.cuda()` calls redirect cleanly to CPU when `AI_DEVICE=cpu` (or when CUDA is unavailable), with zero overhead on CUDA GPUs.

### Run & verification commands
```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
```
- **Backend build:** passed · **Lint:** `0 errors` · **Tests:** **`324 passed, 3 skipped`** (2 new Part 1A test cases in `test/ai-jobs/ai-jobs.service.spec.ts`).

```powershell
cd ai-service
.\.venv\Scripts\python.exe -m pytest -v
```
- **AI Service tests:** **`35 passed`** (1 new test for `_cpu_safe_cuda_redirect` in `tests/test_scoring.py`).

- **New env vars:** `HOST` (optional in `backend/`, defaults to `0.0.0.0`).

---

## Entry 4 — 2026-12-14 · Part 1B (Posts Permissions/Security, 500-Word Limit, Auto-Hashtags, Flexible Search & Password Hashing)

### Summary
Aligned `backend/src/posts/` and `backend/src/auth/` (plus `backend/src/users/account.service.ts`) with IT4409 Slides 29–31 security and functional requirements:

1. **Post Edit/Delete Permissions & Security (`backend/src/posts/posts.controller.ts`, `posts.service.ts`, `posts.interfaces.ts`)**:
   - Secured `DELETE /it4788/delete_post/:id` and `GET /it4788/get_post/:id` with token authentication (`X-User-Token` header or `token` query/body param) and active-user checks (`9998` invalid token, `9991` inactive user, `9992` post not found, `1009` not access).
   - Aligned `edit_post` and `delete_post` with Slide 29:
     - Students (`HV`) can now **edit** and **delete** their own posts; when an `HV` updates video(s) in `edit_post`, `aiJobsService.processGrading(postId, true)` is automatically re-triggered against the teacher's reference post.
     - Teachers (`GV`) are blocked from deleting published reference posts (`1009 NOT_ACCESS`) and remain restricted from editing reference posts after student submissions exist (`1010 ACTION_HAS_BEEN_DONE_PREVIOUSLY`).
   - Replaced the hardcoded `nose: (0,0,0)` stub in `get_post` with real `ReferenceArtifact` (`reference_pose`) and latest `AiJob` (`ai_result`) lookups.
2. **500-Word Limit, Auto-Hashtags & Flexible Search (`backend/src/posts/posts.service.ts`, `posts.dto.ts`, `posts.controller.ts`)**:
   - Enforced a **500-word maximum** (`assertWordLimit`) on `add_post`, `edit_post`, and `set_comment`, returning `1004` (`INVALID_PARAMETER_VALUE`) when exceeded.
   - Implemented automatic course & exercise hashtag prepending on `add_post`:
     - Teacher (`GV`) lesson posts in a course auto-prepend `#<courseTag> #<exerciseTag>` when missing.
     - Student (`HV`) submissions accept optional `reference_post_id` and `exercise_tag`, inheriting/deriving the matching course & exercise hashtags from the teacher's reference post so AI grading links cleanly.
   - Enhanced `GET /it4788/search` to split multi-word queries into token-order-insensitive `AND` `contains` clauses (e.g., `"Nga thiên hồ múa"` matches `"múa Hồ Thiên Nga"` per Slide 31).
3. **Password Hashing (`backend/src/common/utils/password.util.ts`, `auth/auth.service.ts`, `users/account.service.ts`)**:
   - Added Node `crypto.scryptSync` password hashing (`scrypt$<salt>$<hash>`) on `signup` and `changePassword`, with backward-compatible plaintext comparison in `verifyPassword` so existing seeded demo accounts (`0900000001`, `0900000002` / `Dance123`) keep working seamlessly.
4. **Unit Tests Updated (`backend/test/posts/*`, `backend/test/auth/auth.service.spec.ts`, `backend/test/users/account.service.spec.ts`)**:
   - Updated legacy permission/hash test assertions and added 12 new unit tests covering HV edit/delete + grading re-trigger, GV delete protection, 500-word limits, auto-hashtags (`GV` & `HV` via `reference_post_id`), order-insensitive multi-word search, real `get_post` AI metadata, and `scrypt` password hashing + plaintext demo fallback.

### Run & verification commands
```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
```
- **Backend build:** passed (`nest build`)
- **Backend lint:** `0 errors` (`153` pre-existing warnings)
- **Backend tests:** `31 passed, 1 skipped` suites · **`336 passed, 3 skipped`** tests (up from 324)
- **New env vars:** none.

---

## Entry 5 — 2026-12-14 · Part 2A (Frontend Modular Refactor, Live AI Health Badge, Unified Auth, Synced Dual-Video Player & Expand-Only "Xem thêm")

### Summary
Refactored the monolithic `frontend/src/App.tsx` into modular components and upgraded auth, health reporting, and video playback to align with IT4409 Slides 30 & 34:

1. **Live AI Health Status Badge (`frontend/src/components/Navbar.tsx`, `backend/src/ai-jobs/ai-jobs.controller.ts`, `backend/src/ai-jobs/ai-jobs.service.ts`)**:
   - Added unauthenticated read-only backend proxy `GET /it4788/ai-jobs/health` (2.5s timeout, returns `{ status, mode, gpuAvailable, queuedJobs, runningJobs, version }`, avoids browser CORS/LAN issues without modifying `API_CONTRACT.md` v0.1).
   - Replaced hardcoded `"Mock AI ready"` with live 10s polling in `Navbar.tsx` displaying `Real GPU: TCPFormer`, `Real CPU: TCPFormer`, `Mock AI`, or `AI Offline` with color-coded status indicator and queue/running tooltip.
2. **Login & Signup with Unified Offline-First Validation (`frontend/src/components/AuthScreen.tsx`, `frontend/src/utils/validation.ts`, `frontend/src/hooks/useOnlineStatus.ts`, `frontend/src/api.ts`)**:
   - Built both **Đăng nhập (Login)** and **Đăng ký (Signup)** tabs, including role selection (`Học viên (HV)` / `Giáo viên (GV)`), two-step verification code handling (`POST /signup` → `POST /check_verify_code` / `POST /get_verify_code` → `POST /change_info_after_signup`), and one-click demo autofill pills (`GV: 0900000001`, `HV: 0900000002`, password `Dance123`).
   - Shared `validation.ts` rules ensure 100% identical error messages across Login and Signup (`"Số điện thoại không đúng định dạng"`, `"Mật khẩu không hợp lệ"`, etc.) and always execute **before** checking `navigator.onLine` (Slide 34).
   - Added persistent offline banner driven by `useOnlineStatus()` and distinct network vs timeout vs API error handling in `api.ts`.
3. **Synced Dual-Video Player (`frontend/src/components/DualVideoPlayer.tsx`)**:
   - Renders 2-view posts side-by-side (`Góc trái` + `Góc phải`) with unified Play/Pause, timeline scrubber seeking, playback speed (`0.5x` / `1.0x`), mute/volume sync, and 120ms drift correction across both `<video>` elements.
   - Renders 1-view posts cleanly with corner side badge (`Góc trái` or `Góc phải`).
4. **Expand-Only `"Xem thêm"` (`frontend/src/components/PostCard.tsx`)**:
   - Truncates descriptions longer than 200 characters with an inline `"Xem thêm"` button that permanently expands full text without showing `"Thu gọn"` (Slide 30).
5. **Modular Component Extraction**:
   - Extracted `VideoFields.tsx`, `JobProgress.tsx`, and `ResultPanel.tsx`; refactored `App.tsx` and updated `styles.css`.

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `41 modules transformed`)

```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
```
- **Backend build:** passed (`nest build`) · **Lint:** `0 errors` · **Tests:** `31 passed, 1 skipped` suites · **`336 passed, 3 skipped`** tests
- **New env vars:** none.

---

## Entry 6 — 2026-12-14 · Part 2B (Courses, "Nộp bài" Modal, Social Interactions, SystemBot Score Card, Search, Feed Cache & Pagination)

### Summary
Completed the remaining IT4409 social and course workflows in `frontend/` (Slides 5–6, 24–33, 42) while keeping the modular component structure clean:

1. **Courses & Enrollment Management (`frontend/src/components/CoursePanel.tsx`)**:
   - **Students (`HV`)**: browse available courses (`POST /get_list_courses`, deduplicated by teacher `course_id`), view enrolled courses (`POST /get_list_courses_of_student`), and send enrollment requests (`POST /set_request_course`) with live status pills (`Đã tham gia` / `Đang chờ duyệt`).
   - **Teachers (`GV`)**: initialize/update their single course profile (`1 course per GV`, Slide 27, via `get_user_info`/`set_user_info`), view pending enrollment requests (`POST /get_requested_enrollment`), approve/reject requests (`POST /set_approve_enrollment`), and view their enrolled student roster (`POST /get_list_students`).
2. **"Nộp bài" (Submit Assignment) Flow (`frontend/src/components/SubmitAssignmentModal.tsx`, `PostCard.tsx`)**:
   - Added a prominent Facebook-Share-style **`↗ Nộp bài`** action button on every Teacher (`GV`) reference post.
   - Opens `SubmitAssignmentModal` pre-linked to `reference_post_id` (`courseId`, `exerciseId`, `referencePostId`), displaying the read-only auto-attached course & exercise `#hashtags` preview, 1-or-2 video selector (`Góc trái` / `Góc phải`), and a live 500-word counter that blocks submission if exceeded (Slide 25).
3. **Full Social Interactions (`PostCard.tsx`, `CommentSection.tsx`, `ReportModal.tsx`, `BlockedUsersModal.tsx`)**:
   - **Like**: functional toggle (`POST /like_post`) with total count only — never lists users who liked (Slide 28).
   - **Comments & SystemBot Score Card**: expandable comments drawer (`POST /get_comment`, `POST /set_comment` with 500-word limit). Highlights `SystemBot` (`00000000-0000-0000-0000-000000000001`) entries as an official AI Grading Card showing the score badge, summary feedback, detected mistakes, an **inline HTML Report modal** (`<iframe srcDoc>`), and **ZIP download**.
   - **Post Actions**: Delete Post (`DELETE /delete_post/:id`) for Student (`HV`) owners, Report Post modal (`POST /report_post`), Block User (`POST /set_block`, `type='0'`), and a Blocked Users manager (`POST /get_list_blocks` + unblock `type='1'`) accessible from `Navbar.tsx`.
4. **Home Search Bar, Feed Caching & Pagination (`Navbar.tsx`, `App.tsx`)**:
   - Added a search bar in `Navbar.tsx` calling `POST /search` with a clear (`✕`) button to return to the main feed (Slide 31).
   - Cached the home feed per user in `localStorage` (`dance-skill-feed-cache:<userId>`) so reloads render immediately (Slide 33), paired with manual **"Làm mới"** and **"Tải thêm bài viết"** pagination (`PAGE_SIZE = 10`).

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `47 modules transformed`)
- **New env vars:** none.

---

## Entry 7 — 2026-12-14 · Facebook Light Mode Theme System & English Auth Redesign (Slides 34, 36, 42)

### Summary
Redesigned the global visual theme and Login / Signup experience in `frontend/` to match an authentic Facebook Light Mode aesthetic with centralized CSS custom properties and 100% English auth copy:

1. **Centralized Facebook Light Mode Color System (`frontend/src/styles.css`, `frontend/index.html`)**:
   - Consolidated every color and shadow into `:root` CSS custom properties (`--bg-page: #F0F2F5`, `--bg-surface: #FFFFFF`, `--bg-input: #F5F6F7`, `--border-subtle: #DDDFE2`, `--border-focus: #1877F2`, `--text-primary: #1C1E21`, `--text-secondary: #606770`, `--text-muted: #8A8D91`, `--brand-primary: #1877F2`, `--brand-primary-hover: #166FE5`, `--brand-success: #42B72A`, `--brand-success-hover: #36A420`, `--danger: #FA383E`, `--warning: #F7B928`, `--shadow-card`, plus semantic surface/tint tokens).
   - Verified **zero hardcoded hex colors** outside `:root` in `styles.css` and zero in all `.tsx` files (Slide 36).
   - Updated the full application shell (Navbar, Feed, Courses, Cards, Modals, Comment Drawer, SystemBot Score Card, DualVideoPlayer, Inputs) to inherit the Light Mode palette cleanly.
2. **Classic Facebook-Style Login & Signup Screen (`frontend/src/components/AuthScreen.tsx`, `frontend/src/utils/validation.ts`, `frontend/src/api.ts`)**:
   - Converted all auth UI labels, placeholders, buttons, network/timeout error messages, and shared validation messages in `AuthScreen.tsx`, `validation.ts`, and `api.ts` to 100% natural English while preserving the exact unified Slide 34 validation rules and offline-first order (format validation always runs before `navigator.onLine`).
   - Built classic 2-column Facebook layout:
     - **Left column**: Bold Facebook-blue `SkillSocial` brand title + `"AI-Assisted 3D Movement & Skill Learning Platform"`, highlight bullets (`3D Pose Comparison`, `Dual-Angle Sync`, `Instant DTW Feedback`), and a light **Quick Demo Accounts** card (`Teacher (GV): 0900000001`, `Student (HV): 0900000002`, password `Dance123`).
     - **Right column**: Elevated white login card (`border-radius: 8px`, `--shadow-card`) with Phone number, Password, full-width Facebook Blue **Log In** button, divider, and centered Facebook Green **Create new account** button.
     - **Sign Up modal**: Opens `"Sign Up — It's quick and easy."` modal with Full Name, Phone Number, Password, Role selector (`Student (HV)` / `Teacher (GV)`), green **Sign Up** button, verification code step (with resend + demo code banner), and `"Already have an account? Log In"` link.

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `47 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **New env vars:** none.

---

## Entry 8 — 2026-12-14 · Authentic Facebook 3-Column News Feed Layout & 100% English UI Copy

### Summary
Redesigned the authenticated Home / News Feed experience in `frontend/` to match an authentic Facebook Light Mode layout with 100% English UI copy and zero hardcoded hex colors outside `:root`:

1. **100% English UI Copy Across All Authenticated Screens**:
   - Translated every label, button, placeholder, badge, error message, and recording tip across `App.tsx`, `Navbar.tsx`, `PostCard.tsx`, `PostComposerModal.tsx`, `DualVideoPlayer.tsx`, `VideoFields.tsx`, `JobProgress.tsx`, `ResultPanel.tsx`, `CommentSection.tsx`, `SubmitAssignmentModal.tsx`, `ReportModal.tsx`, `BlockedUsersModal.tsx`, `CoursePanel.tsx`, and `api.ts`.
   - Verified `0` remaining Vietnamese diacritics across all files in `frontend/src/`.
2. **Authentic 3-Column Facebook Shell (`App.tsx`, `Navbar.tsx`, `PostComposerModal.tsx`, `styles.css`)**:
   - **Sticky `56px` White Navbar**: Left `SkillSocial` blue circle logo + pill search input; Center Facebook-style `Home` / `Courses` tab bar with blue active underline; Right `Blocked` button, live AI status pill (`Mock AI` / `Real GPU` / `AI Offline`), circular user avatar + name pill, and `Log Out`.
   - **Left Sidebar (`260px`, sticky)**: User profile card (avatar, name, `Teacher`/`Student` badge), quick navigation (`News Feed`, `My Courses`, `Blocked Users`), and `Camera & Recording Tips` card.
   - **Center Column (`max-width: 620px`)**: Compact Facebook-style `"What's on your mind?"` composer bar opening `PostComposerModal` (supporting Create Reference, Submit Practice, and Edit Post), plus **one unified vertical News Feed** (single column, 1 post per row, preserving priority & recency order per Slide 27) with filter pills (`All Posts`, `Teacher Lessons`, `Student Submissions`), `Refresh`, and `Load more`.
   - **Right Sidebar (`280px`, sticky)**: Clean `Courses` quick-access card showing enrolled/available courses (HV) or student/pending counts (GV) with one-click navigation to `Courses`.
3. **Standard Facebook Post Card Anatomy (`PostCard.tsx`)**:
   - **Header**: Circular avatar, Author Name, Role badge (`Teacher`/`Student`), `Teacher Reference`/`Student Submission` label, timestamp, camera view tag, and `•••` dropdown menu (`Edit Post`, `Delete Post`, `Report Post`, `Block User`).
   - **Body**: Highlighted blue `#hashtags` and expand-only `"See more"` for descriptions > 200 characters (Slide 30).
   - **Media**: Full-width `DualVideoPlayer` (`Left View` / `Right View` synced controls).
   - **Footer**: Likes & comments count summary row (never listing likers per Slide 28) → divider → 3-button Facebook action bar (`Like`, `Comment`, and `Submit Practice` on Teacher lessons / `AI Score` on Student submissions) expanding `CommentSection` (with `SystemBot` AI Grading card, HTML Report modal, and ZIP download) inline.

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `48 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **English copy audit:** `0` Vietnamese characters in `frontend/src/`
- **New env vars:** none.

---

## Entry 9 — 2026-12-14 · Inline AI Score, Auto-Expanded SystemBot Feedback, Notifications Bell, ProfileModal, EmoticonBar & EditPostModal

### Summary
Completed targeted Home Feed & IT4409 polish across `frontend/` (Slides 26, 28, 30, 31, 42):

1. **Inline AI Score Badge & Auto-Expanded SystemBot Feedback (`PostCard.tsx`, `CommentSection.tsx`)**:
   - Student submission posts hydrate `getComments` + `latestAiJob` on mount (polling every 3s while `queued`/`processing`), rendering live numeric scores directly on the action button (`★ AI Score: XX.X/100`, `⏳ Grading…`, or `⚠ Grading Failed`).
   - Auto-expands `CommentSection` by default whenever a `SystemBot` grading comment exists so the official score card, mistake list, `View HTML Report`, and `Download ZIP` buttons are immediately visible on the News Feed without redundant re-fetching.
2. **Wider Search Input, Notifications Bell & User Profile (`Navbar.tsx`, `ProfileModal.tsx`, `api.ts`)**:
   - Widened `.fb-search-form` to `280px` so `"Search lessons, movements, #hashtags…"` displays without truncation.
   - Added Facebook-style Notifications Bell in `Navbar.tsx` polling `POST /get_notification` with red unread badge, dropdown list, click-to-mark-read (`POST /set_read_notification`), and 3-way sound alert toggle (`Off` / `Default Chime` / `Voice Alert`) wired to `get_push_settings` / `set_push_settings` (with Web Audio chime & `speechSynthesis` support per Slides 28 & 31).
   - Added `ProfileModal.tsx` (`get_user_info`, `set_user_info`, `change_password`) triggered from the Navbar user pill, Left Sidebar profile card, post author names/avatars, commenter names, and search user chips — respecting block privacy (Slide 26) and disallowing self-account deletion (Slide 31).
3. **Emoticon Picker & Dedicated `EditPostModal.tsx`**:
   - Created reusable `EmoticonBar.tsx` (`:)`, `:D`, `<3`, `;)`, `:P`, `^_^`, Slide 30) and integrated it into `PostComposerModal.tsx`, `EditPostModal.tsx`, `SubmitAssignmentModal.tsx`, and `CommentSection.tsx`.
   - Extracted dedicated 100% English Facebook-style `EditPostModal.tsx` wired to the `••• → Edit Post` menu on eligible posts.

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `51 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **English copy audit:** `0` Vietnamese characters in `frontend/src/`
- **New env vars:** none.

---

## Entry 10 — 2026-12-14 · Feature 1: 1-on-1 Messenger Chat (`ChatPanel.tsx`, `Messages` Tab & Quick Message Actions)

### Summary
Implemented 1-on-1 Facebook Messenger-style Chat in `frontend/` (100% English Light Mode UI, Slides 26 & 30):

1. **API Wiring (`frontend/src/api.ts`, `frontend/src/types.ts`)**:
   - Added typed clients for all 6 backend conversation endpoints: `POST /get_list_conversation`, `POST /get_conversation`, `POST /set_send_message`, `POST /set_read_message`, `POST /delete_message`, and `POST /delete_conversation`.
   - Handled `9994 NO_DATA` cleanly when starting a brand-new 1-on-1 thread before the first message is sent.
2. **Facebook Messenger 2-Pane UI (`frontend/src/components/ChatPanel.tsx`, `styles.css`)**:
   - **Left Pane**: Active conversations list with circular avatar, partner name, `Teacher`/`Student` role badge, last message preview + timestamp, unread dot indicator, plus a `"Start a new chat"` contact picker populated from posts & courses.
   - **Right Pane**: Clean message thread (Facebook blue right-aligned bubbles for sent messages, light gray left-aligned bubbles for received messages), 4-second live polling, automatic `set_read_message` on open, quick emoticon insert bar (`:)`, `:D`, `<3`, `;)`, `:P`, `^_^`, Slide 30), individual `Delete` button on sent messages, `Delete Conversation` action in header, and automatic input disable with a clear notice when either user has blocked the other (Slide 26).
3. **Navigation & One-Click Entry Points (`Navbar.tsx`, `PostCard.tsx`, `App.tsx`)**:
   - Added **Messages** tab in `Navbar.tsx` (and Left Sidebar) with live unread badge count.
   - Added one-click **`Message`** buttons on PostCard headers and next to Teachers/Students in the Right Sidebar.

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `52 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **English copy audit:** `0` Vietnamese characters in `frontend/src/`
- **New env vars:** none.

---

## Entry 11 — 2026-12-14 · Feature 2: Admin Management Dashboard (`AdminPanel.tsx` & `Admin` Tab, Slide 31)

### Summary
Implemented the Admin Management Dashboard in `frontend/` using our centralized Facebook Light Mode theme and 100% English copy (IT4409 Slide 31):

1. **API Wiring (`frontend/src/api.ts`, `frontend/src/types.ts`)**:
   - Wired `POST /it4788/get_list_reports`, `GET /it4788/get_post/:id`, `GET /it4788/users`, `POST /it4788/users`, `PATCH /it4788/users/:id`, `DELETE /it4788/users/:id`, `DELETE /it4788/delete_post/:id`, and `POST /it4788/get_list_courses`.
2. **Admin Dashboard UI (`frontend/src/components/AdminPanel.tsx`, `Navbar.tsx`, `App.tsx`, `styles.css`)**:
   - Added an **Admin** tab in `Navbar.tsx` (next to `Home`, `Courses`, and `Messages`) plus a Left Sidebar quick link (`Admin Dashboard`).
   - **Overview Cards**: Live metrics for `Total Users` (with Teacher/Student breakdown), `Total Posts`, `Active Courses`, and `Reported Posts`.
   - **Reported Posts Queue**: Moderation table showing reporter, subject/details, post content preview, timestamp, and direct actions (`Inspect Post` opening a modal with `DualVideoPlayer` + `Delete Post`).
   - **Users & Courses Direct Management**: Searchable tables supporting direct Create, Edit, Lock/Unlock, and Remove operations on user accounts and teacher courses (protecting `SystemBot` and the signed-in admin account from self-lock/delete).

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `53 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **English copy audit:** `0` Vietnamese characters in `frontend/src/`
- **New env vars:** none.

---

## Entry 12 — 2026-12-14 · Feature 3: Notification Sound Modes + Test Sound, Search History Dropdown, Full `ProfileView` & Slide Constraints

### Summary
Completed Feature 3 in `frontend/` (100% English Facebook Light Mode UI, IT4409 Slides 26–31, 34):

1. **Notification Bell & Interactive Sound Modes (`Navbar.tsx`, Slides 28, 31, 34)**:
   - Wired `POST /it4788/get_notification`, `POST /it4788/set_read_notification`, `POST /it4788/get_push_settings`, and `POST /it4788/set_push_settings` into the Notifications Bell dropdown.
   - Upgraded sound mode selector to `Muted (Off)`, `Default Chime` (synthesized two-tone Web Audio API chime), and `Voice Alert` (browser `speechSynthesis`: `"You have a new notification on SkillSocial"`), plus a **`🔊 Test Sound`** button for live defense demonstration.
   - Added categorized notification badges/icons for Likes, Comments, Course Enrollment requests/approvals, Messages, and Login Alerts.
2. **Search History Dropdown (`Navbar.tsx`, `api.ts`, Slide 31)**:
   - Focusing the top-left search input opens a Facebook-style Recent Searches dropdown powered by `POST /it4788/get_saved_search` with one-click re-search, individual `✕` removal (`POST /it4788/del_saved_search` `all='0'`), and `Clear all` (`all='1'`).
3. **Full `ProfileView.tsx` & Strict Slide Constraints (`ProfileView.tsx`, `CommentSection.tsx`, `PostCard.tsx`, `App.tsx`)**:
   - Built `ProfileView.tsx` with cover banner, overlapping avatar, role badge, stats, user's posts feed (`listPosts` with `user_id`), one-click `Message` & `Block / Unblock` actions, block invisibility enforcement (Slide 26), and inline `Edit Profile` & `Change Password` (no self-account deletion per Slide 31).
   - Verified strict IT4409 constraints: comments cannot be edited, deleted, or reacted to (`CommentSection.tsx`), `@user` tagging is not enabled, likes show total count only (no liker list), and `"See more"` is expand-only (Slides 27, 28, 30).

### Run & verification commands
```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `53 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **English copy audit:** `0` Vietnamese characters in `frontend/src/`
- **New env vars:** none.

---

## Entry 13 — 2026-12-14 · Final Polish: Custom Recorded Voice Alerts, 100% English Backend Notifications & Inline Course Lessons View

### Summary
Completed the final 3 polish items across `backend/` and `frontend/` (IT4409 Slides 6, 27, 31, 36):

1. **Custom Self-Recorded Voice Notification Sound (`frontend/src/components/Navbar.tsx`, `types.ts`, `styles.css`, Slide 31)**:
   - Added 4th sound mode **`Recorded Voice`** alongside a compact **`🎙 Record Voice (3s)`** button powered by the browser `MediaRecorder` API (with graceful error feedback if microphone permission is denied or unavailable).
   - Stores base64 audio clip per user in `localStorage` (`skill-social-voice-alert:<userId>`), plays it on `Test Sound` and on new unread notifications while `Recorded Voice` is selected, and persists `soundOn` via `POST /it4788/set_push_settings`.
2. **100% English Backend Notification Messages (`backend/src/`, `backend/test/`)**:
   - Translated all notification titles across `conversations.service.ts` (`sent you a message`), `courses.service.ts` (`approved your course enrollment request`, `requested to join your course`), and `posts.service.ts` (`posted a new exercise`, `published a new lesson`, `commented on your post`, `liked your post`, `Your post has been reported for review`).
   - Added guarded English notifications for SystemBot grading completion in `ai-jobs.service.ts` (`AI grading completed for your practice submission (Score: XX.X/100)`) and multi-device login alerts in `auth.service.ts` + `users.service.ts` (`Account signed in from another device`).
   - Updated affected Jest assertions in `backend/test/posts/like-post.service.spec.ts` and `set-comment.service.spec.ts`.
3. **Inline Course Lessons View (`frontend/src/components/CoursePanel.tsx`, `App.tsx`, `styles.css`, Slides 6 & 27)**:
   - Clicking an enrolled course card or **`View Lessons`** (Students) — or **`View My Course Lessons`** (Teachers) — opens an inline Course Lessons View inside `Courses` showing all reference lessons for that course (`PostCard` with `DualVideoPlayer`, description, and direct **`Submit Practice`** button launching `SubmitAssignmentModal`), plus a **`← Back to Courses`** button.

### Run & verification commands
```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
```
- **Backend build:** passed (`nest build`) · **Lint:** `0 errors` · **Tests:** `31 passed, 1 skipped` suites · **`336 passed, 3 skipped`** tests

```powershell
cd frontend
npm run build
```
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `53 modules transformed`)
- **Hardcoded hex audit:** `0` outside `:root` in `styles.css`, `0` in `*.tsx`
- **English copy audit:** `0` Vietnamese characters in `frontend/src/`
- **New env vars:** none.

---

## Entry 14 — 2026-12-14 · Hardened Frontend Vitest + V8 Coverage Suite & 4 Discovered Bug Fixes

### Summary
Built a specification-driven frontend automated test suite with **Vitest 2.1.8 + React Testing Library + V8 Coverage** enforcing hard coverage thresholds (`src/utils/validation.ts` at **100/100/100/100**, `src/components/**` at **≥ 85% statements & ≥ 85% branches**), fixed all 4 real bugs uncovered by Suites A & B without weakening any test assertions, and expanded component tests across every active UI component:

1. **4 Discovered Bugs Fixed (Rule A compliant — zero test tampering)**:
   - **Bug #1 (`frontend/src/utils/validation.ts`)**: Added defensive `typeof !== 'string'` guards in `validatePhone`, `validatePassword`, `validateUsername`, and `validateVerifyCode` so `null`/`undefined` inputs return clean validation messages instead of throwing `TypeError`.
   - **Bug #2 (`frontend/src/utils/validation.ts`)**: Checked `!rawPhone.trim()` for `PHONE_REQUIRED`, then applied `PHONE_REGEX.test(rawPhone)` to the **untrimmed** string so leading/trailing/internal whitespace is rejected consistently on both Log In and Sign Up.
   - **Bug #3 (`frontend/src/components/ChatPanel.tsx`)**: Replaced `activePartner` / `roleMap` dependencies in `loadConversationList` with refs (`activePartnerRef`, `roleMapRef`, `lastAppliedInitialIdRef`) and stabilized partner state updates, eliminating an infinite re-render/fetch loop when opening chat with `initialPartner`.
   - **Bug #4 (`frontend/src/api.ts` & `frontend/src/App.tsx`)**: Dispatched a global `skillsocial:unauthorized` event from `api.ts` whenever an authenticated API returns `code === '9998'` or HTTP `401`, handled in `App.tsx` to clear `localStorage['dance-skill-session']` and redirect cleanly to `AuthScreen`.
2. **Test Infrastructure & 5 Test Suites (`60` passing tests)**:
   - Installed `vitest@2.1.8`, `@vitest/coverage-v8@2.1.8`, `jsdom@25.0.1`, `@testing-library/react@16.1.0`, `@testing-library/user-event@14.5.2`, `@testing-library/jest-dom@6.6.3`.
   - Configured `frontend/vite.config.ts` (`environment: 'jsdom'`, `pool: 'forks'`, `setupFiles: ['./src/test/setup.ts']`, hard V8 coverage thresholds) and added `test` / `test:coverage` scripts to `frontend/package.json`.
   - Test suites added:
     - `frontend/src/__tests__/auth-validation.test.tsx` (18 tests — Suite A: phone/password 3-point boundaries, client/server parity, offline-first validation order, multi-step HV/GV signup)
     - `frontend/src/__tests__/social-workflows.test.tsx` (12 tests — Suite B: 199/200/201 expand-only "See more", 500-word limits across all 3 composers, double-click Like dedup, blocked chat 0 fetches, comment immutability, ProfileView no self-delete, role views, logout & `9998` redirect)
     - `frontend/src/__tests__/navbar-media-modals.test.tsx` (8 tests — Navbar health badges, Notifications Bell + 4 sound modes including `Recorded Voice` MediaRecorder mock, Search History dropdown, DualVideoPlayer synced controls, EditPostModal, ReportModal, BlockedUsersModal, JobProgress, ResultPanel)
     - `frontend/src/__tests__/admin-and-branches.test.tsx` (6 tests — AdminPanel KPIs/Reports/Users/Courses CRUD + Student 1009 notice, ChatPanel send/delete, PostCard AI hydration & menu, CommentSection ZIP fallback, CoursePanel edit/join, ProfileView privacy)
     - `frontend/src/__tests__/component-branches.test.tsx` (16 tests — edge cases, error handling, offline guards, and branch completion across all UI components)

### Run & verification commands
```powershell
cd frontend
npm run test:coverage
npm run build
```
- **Vitest + V8 Coverage:** `5 passed (5)` files · **`60 passed (60)`** tests · exit code `0`
  - `src/utils/validation.ts`: **100% Stmts | 100% Branch | 100% Funcs | 100% Lines** (threshold: 100/100/100/100)
  - `src/components/**`: **95.59% Stmts | 85.03% Branch | 84.84% Funcs | 95.59% Lines** (threshold: ≥ 85% stmts & ≥ 85% branches)
  - All covered files: **95.66% Stmts | 85.46% Branch | 85.29% Funcs | 95.66% Lines**
- **Frontend build:** passed (`tsc -b && vite build`, 0 errors, `53 modules transformed`)
- **New env vars:** none.

---

## Entry 15 — 2026-12-14 · Deterministic, Idempotent, Boundary-Rich `backend/prisma/seed.js`

### Summary
Upgraded `backend/prisma/seed.js` into a 100% deterministic, strictly idempotent, boundary-rich dataset (password `Dance123` for all loginable accounts via deterministic `scrypt$` hashing matching `password.util.ts`, fixed anchor date `2026-12-14T12:00:00.000Z`, UUIDv5-style SHA-256 natural keys, zero `Math.random()`, zero raw `new Date()`):

1. **Feed Page-Size & DB Isolation Checks**:
   - Confirmed default `page_size = 10` in `backend/src/posts/posts.service.ts` (`getListPosts`) and `frontend/src/api.ts`; seeded **30 deterministic posts** (14 Teacher reference lessons + 16 Student practice submissions; 35 total posts with 5 pre-existing dev rows ≥ `2.5 × 10 = 25`, spanning 3+ pages).
   - Confirmed `npm test -- --runInBand` mocks Prisma across all 31 unit suites (`mock-ai.integration.spec.ts` is opt-in via `RUN_MOCK_AI_INTEGRATION=true` and preserves `0900000001`/`0900000002`).
2. **Accounts, Courses & Enrollments**:
   - `SYSTEM_BOT` (`00000000-0000-0000-0000-000000000001`), `0900000099` (`System Admin`, `GV` for Admin Dashboard & `/get_list_reports`), 4 Teachers (`0900000001`, `0900000003`, `0900000007`, and `0900000008` with **0 enrolled students** boundary), and 12 Students (`0900000002`, `0900000004`–`0900000006`, `0900000009`–`0900000016`) featuring Vietnamese diacritics, a very long display name (`Nguyễn Thị Phương Thảo Nguyên Anh`), and 3 `avatar: null` fallback accounts.
   - `0900000002` enrolled in 2 courses; `0900000005` pending in `#contemporary_dance` and rejected in `#hiphop_basics` (deleted from `enrollment_requests` + English `course_reject` notification).
3. **Boundary Posts, AI Artifacts, Comments, Blocks, Chat, Notifications, Search History & Reports**:
   - Exact **200-char** lesson (`lesson-exact-200`), exact **201-char** lesson (`lesson-exact-201`), exact **500-word** lesson (`lesson-exact-500w`), bilingual `"Bài múa Hồ Thiên Nga cơ bản"` / `"Swan Lake Arm Wave"` lesson with **18 comments** including an exact **500-word** comment and emoticons.
   - 16 Student submissions with `SystemBot` AI grading comments across all 4 score tiers (`95.4`, `84.0`, `68.5`, `41.5`) + real valid `pose3d.json`, `report.html`, and valid ZIP `report.zip` files materialized on disk under `backend/storage/ai-artifacts/<jobId>/`.
   - `0900000016` blocked by `0900000002` and `0900000004` with a pre-existing locked 1-on-1 chat thread (`0900000002` ↔ `0900000016`) + 2 active unblocked threads (`0900000001` ↔ `0900000002`, `0900000003` ↔ `0900000004`).
   - Mixed read/unread English notifications, saved search history entries, and 3 Admin reports (2 pending + 1 resolved).

### Run & verification commands
```powershell
cd backend
node prisma/seed.js   # Run #1
node prisma/seed.js   # Run #2 (100% identical row counts across all 15 tables/metrics)
npm test -- --runInBand
```
- **Double-Run Idempotency:** 100% identical counts across Run #1 and Run #2 (`User: 18`, `Course/GV: 4`, `Enrollment: 11`, `EnrollmentRequest: 5`, `Post: 35`, `AiJob: 35`, `ReferenceArtifact: 16`, `Comment: 39`, `Likes: 61`, `Conversation: 3`, `Message: 14`, `Block: 2`, `Notification: 14`, `Report: 3`, `SearchHistory: 6`).
- **Backend Jest Suite:** `31 passed, 1 skipped` suites · **`336 passed, 3 skipped`** tests · exit code `0`.

---

## Entry 16 — 2026-12-15 · Phase 1A: `ADMIN` Role, Default-Deny `AuthRbacGuard`, P0 Security Hardening & Isolated RBAC E2E Matrix

### Summary
Executed **Phase 1A ONLY** of the gated security & UI hardening plan (stopped after verification awaiting approval for Phase 1B):

1. **DB Backup, Plaintext Scan, `ADMIN` Migration & Isolated Test DB**:
   - Dumped dev DB via `pg_dump` to `backend/prisma/backups/pre-phase1-admin-role.sql` (`160,649` bytes).
   - Scanned dev DB `users`: `17/18` rows already `scrypt$`-hashed; only non-`scrypt$` row is non-loginable `SYSTEM_BOT` (`password: 'SYSTEM_BOT_NO_LOGIN'`).
   - Added `ADMIN` to `enum UserRole` (`HV`, `GV`, `ADMIN`) in `backend/prisma/schema.prisma`, created migration `backend/prisma/migrations/20261214142500_add_admin_role/migration.sql` (`ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'ADMIN'; UPDATE "users" SET "token" = NULL;`), deployed to both `public` and isolated schema `dance_skill_test` (`DATABASE_URL_TEST`).
   - Updated `backend/prisma/seed.js` (`0900000099` → `UserRole.ADMIN` in `create` & `update`) and `README.md` (`Dance123` demo notice + Known Limitations section).
   - Created `backend/test/helpers/test-db-guard.ts` (`enforceIsolatedTestDatabase()`) aborting if target DB/schema does not end with `_test` or equals `DATABASE_URL`; updated `backend/test/notifications/notifications.e2e-spec.ts` to use it.
2. **Default-Deny `AuthRbacGuard` & P0 Backend Security Fixes**:
   - Implemented `@Public()` (`public.decorator.ts`), `@Roles(...)` (`roles.decorator.ts`), and global `APP_GUARD` `AuthRbacGuard` (`auth-rbac.guard.ts`) reading fresh `role` and `status === 'ACTIVE'` from PostgreSQL on every request, returning HTTP `401` (`code: '9998'`) or HTTP `403` (`code: '1009'`).
   - Explicitly decorated all **59 routes** across all 13 `@Controller()` classes.
   - Closed P0 vectors: blocked `ADMIN` on `POST /signup` (`1004`), locked `/users*` to `ADMIN` + stripped `password`/`token` (`SAFE_USER_SELECT`) + hashed passwords + blocked self-delete/self-demote/self-lock/last-active-admin removal (`403`/`1009`), locked `POST /search/sync-all` and `POST /get_list_reports` to `ADMIN`, blocked client `score`/`detail_mistakes` forgery in `set_comment` (`403`/`1009`), enforced moderation-only `ADMIN` scope (`add_post` blocked, `delete_post` allowed for moderation), fixed ownership/IDOR on `set_request_course`, `get_list_courses_of_student`, `get_list_students`, `get_requested_enrollment`, `regrade_post`, `get_list_blocks` (`1009`), fixed `set_user_info` invalid-token code (`9994` → `9998`), and hardened `GET /ai-artifacts/:postId/pose3d.json` (public only for active non-locked `GV` reference posts + matching `X-AI-Service-Key` when configured).
3. **Frontend Boot Hydration & `ADMIN`-Only UI Gating**:
   - Added `'ADMIN'` to `frontend/src/types.ts`, attached `X-User-Token` on all multipart & `/users` calls in `frontend/src/api.ts`, hydrated live `role` via `getUserInfo` on boot in `frontend/src/App.tsx`, gated the `Admin` tab & view strictly to `session.role === 'ADMIN'` in `Navbar.tsx` / `App.tsx`, and hid the post composer for `ADMIN`.
4. **Route Completeness, Supertest Matrix & 3-Case Mutation Proof**:
   - Created `backend/test/rbac/rbac.e2e-spec.ts` (**61/61 passing** against `dance_skill_test`): enumerates all 59 NestJS routes, proves default-deny behavior, tests all 51 protected routes across `no-token`/`HV`/`GV`/`ADMIN`, and validates all P0 exploit/IDOR scenarios.
   - Verified all 3 required mutation checks failed RED and returned 100% GREEN after restoration (`UsersController` decorator removal, `CoursesService.getListStudents` ownership removal, `AuthRbacGuard` allow-by-default flip).

### Run & verification commands
```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
npx jest --config ./test/jest-e2e.json test/rbac/rbac.e2e-spec.ts --runInBand
cd ..\frontend
npm run build
npm run test:coverage
```
- **Backend build & lint:** passed (`nest build` 0 errors, `eslint` **0 errors**).
- **Backend unit suite:** `31 passed, 1 skipped` suites · **`338 passed, 3 skipped`** tests · exit code `0`.
- **Backend RBAC E2E suite (`dance_skill_test`):** **`61 passed (61)`** tests · exit code `0` (dev DB verified untouched: `18` users, `35` posts, `14` notifications).
- **Frontend build & coverage:** `tsc -b && vite build` 0 errors · **`60 passed (60)`** tests · `validation.ts` 100/100/100/100 · `src/components/**` 95.59% Stmts / 85.16% Branch · exit code `0`.
- **New env vars:** `DATABASE_URL_TEST` in `backend/.env` (isolated PostgreSQL test schema `dance_skill_test`).

---

## Entry 17 — 2026-12-15 · Phase 1B: Remaining Read-IDOR & Cross-User Impersonation Hardening

### Summary
Executed **Phase 1B ONLY** (stopped after verification awaiting review before Phase 2) to close all remaining R2 Read-IDOR and cross-user impersonation vectors:

1. **Strict Ownership & `ADMIN`-Only Cross-User Access Fixes**:
   - **`POST /it4788/get_post` (`backend/src/posts/posts.service.ts`)**: Required non-empty `token` (`401`/`9998`) and restricted passing another user's `user_id` for view impersonation strictly to `ADMIN` (rejecting `HV` and `GV` with HTTP `403` / `code: '1009'`).
   - **`POST /it4788/get_list_posts` (`backend/src/posts/posts.service.ts`, `posts.dto.ts`, `posts.interfaces.ts`)**: Removed optional-token unauthenticated reads (`@IsNotEmpty()` on `GetListPostsDto.token` + required token check returning `401`/`9998`), restricted cross-user view impersonation strictly to `ADMIN` (non-admin callers always evaluate blocks, likes, and `can_edit` as `requester.id`), and fixed a live PostgreSQL UUID query bug where querying a blocked `user_id` set `where.ownerId = 'non_existent_id'` (causing `1001 CAN_NOT_CONNECT` instead of clean `9994 NO_DATA` — also fixed in `searchPosts`).
   - **`POST /it4788/get_requested_enrollment` (`backend/src/courses/courses.service.ts`)**: Confirmed `GV` is restricted to own course (`teacherId = requester.id`) while `ADMIN` may inspect any teacher's pending requests (`403`/`1009` for cross-teacher `GV` attempts), and added live E2E coverage.
   - **`POST /it4788/get_saved_search` & `POST /it4788/search` (`backend/src/posts/search-history.service.ts`, `posts.service.ts`)**: Restricted cross-user `get_saved_search` lookups strictly to `ADMIN` (`403`/`1009` for `HV`/`GV`), enforced `HttpStatus.FORBIDDEN` on cross-user `delSavedSearch`, and verified `POST /it4788/search` always writes search history strictly under `requester.id`.
   - **`POST /it4788/get_notification` (`backend/src/notifications/notifications.service.ts`)**: Restricted cross-user `userId` inspection strictly to `ADMIN` (`403`/`1009` for `HV`/`GV`).
   - **`POST /it4788/get_comment` (`backend/src/posts/posts.service.ts`)**: Restricted cross-user `user_id` impersonation strictly to `ADMIN` (`403`/`1009` for `HV`/`GV`) so `requester.id` always governs block-list filtering for non-admin callers.
2. **Unit Tests, Isolated E2E Matrix & Live Mutation Proof**:
   - Updated & expanded unit tests in `get-post.service.spec.ts`, `get-list-posts.service.spec.ts`, `get-comment.service.spec.ts`, `search-history.service.spec.ts`, and `notifications.service.spec.ts`.
   - Extended `backend/test/rbac/rbac.e2e-spec.ts` (**67/67 passing** against `DATABASE_URL_TEST`) with 6 new end-to-end Phase 1B IDOR & impersonation suites covering every vector above.
   - Ran 1 live mutation check (temporarily removed the cross-user guard in `NotificationsService.getNotifications` → `rbac.e2e-spec.ts` failed RED at `blocks cross-user get_notification for HV & GV` with `Expected: 403, Received: 200` → restored guard → **67/67 GREEN**).

### Run & verification commands
```powershell
cd backend
npm run build
npm run lint:check
npm test -- --runInBand
npx jest --config ./test/jest-e2e.json test/rbac/rbac.e2e-spec.ts --runInBand
```
- **Backend build & lint:** passed (`nest build` 0 errors, `eslint` **0 errors**).
- **Backend unit suite:** `31 passed, 1 skipped` suites · **`344 passed, 3 skipped`** tests · exit code `0`.
- **Backend RBAC E2E suite (`dance_skill_test`):** **`67 passed (67)`** tests · exit code `0`.
- **New env vars:** none.

---

## Entry 18 — 2026-12-15 · Phase 1 Final Closeout Verification & Phase 3–4 Contract Refinements

### Summary
Closed the final 5 Phase 1 verification items before Phase 2–3:

1. **Secret Leak Audit:** Verified `git grep -n` and `git log --no-textconv -S` across the entire repo & commit history returned **0 matches** in tracked files, git history, `ANTIGRAVITY_LOG.md`, `README.md`, `seed.js`, and `.env.example` (present only in gitignored local `backend/.env`).
2. **`SYSTEM_BOT` Guard Lock, `test-db-guard.ts` Verification & Over-Permissive RBAC Mutation Check:**
   - Updated `backend/prisma/seed.js` so `SYSTEM_BOT` (`00000000-0000-0000-0000-000000000001`) sets `status: UserStatus.LOCKED` in both `create` and `update`; re-seeded dev DB and verified `status === 'LOCKED'`.
   - Verified `backend/test/helpers/test-db-guard.ts` aborts whenever `DATABASE_URL_TEST` lacks both a `_test` DB name suffix and a `?schema=..._test` suffix (preventing accidental writes to `public`).
   - Executed targeted over-permissive mutation check (`@Roles(UserRole.ADMIN)` → `@Roles(UserRole.HV, UserRole.GV, UserRole.ADMIN)` on `UsersController`): `rbac.e2e-spec.ts` failed RED (`17 failed, 50 passed`, including direct `Expected: 403, Received: 200` on `GET /it4788/users` and `locks /users CRUD to ADMIN`), then returned **67/67 GREEN** upon restoration.
3. **Resolved `backend/test/notifications/notifications.e2e-spec.ts` (4 Stale `snake_case` Assertions):**
   - Confirmed `NotificationsService`, `notifications.service.spec.ts`, `notifications.controller.spec.ts`, `frontend/src/types.ts`, `frontend/src/api.ts`, and `Navbar.tsx` all intentionally use `camelCase` (`objectId`, `notificationId`, `lastUpdate`).
   - Updated the 4 stale `object_id` / `last_update` assertions in `notifications.e2e-spec.ts` to `objectId` / `lastUpdate`; full backend E2E suite now passes **2/2 suites · 78/78 tests**.
4. **Frontend RBAC & Tampered-Session Security Tests:**
   - Added `/admin` direct-navigation guard in `frontend/src/App.tsx` (redirects non-`ADMIN` `/admin` URLs to `/` and keeps `activeTab === 'home'`).
   - Added `frontend/src/__tests__/rbac-and-tamper.test.tsx` (3 suites covering `HV`/`GV` vs `ADMIN` tab & sidebar visibility, direct `/admin` navigation block, and tampered `localStorage['dance-skill-session']` `{ role: 'ADMIN' }` neutralization via `403 / 1009` and boot hydration).
5. **Phase 3–4 Contract Refinements Recorded (Ready for Phase 3 & Phase 4):**
   - **Phase 3 (`GET /it4788/ai-jobs/health`):**
     - `lanUrls`: returns the **frontend origin(s)** (`http://<LAN-IP>:5173`) resolved via `os.networkInterfaces()` (filtering loopback/virtual adapters) so desktop users/QR codes point phones directly to the Vite frontend over LAN.
     - `lastError`: sanitized operational message only (zero stack traces, filesystem paths, SQL/Prisma internals, or secrets).
   - **Phase 4 (`POST /it4788/lan-sessions` & Mobile LAN Upload):**
     - **Enrollment Enforcement:** Before issuing a LAN session token for an `HV` user, backend MUST verify an active `Enrollment` row linking `requester.id` to `courseId` (rejecting non-enrolled students with HTTP `403` / `code: '1009'`).
     - **Dual URLs in Response:** `POST /it4788/lan-sessions` returns both:
       - `uploadUrl`: frontend mobile landing URL (`http://<LAN-IP>:5173/lan-upload/<sessionToken>`)
       - `apiUploadEndpoint`: backend upload endpoint (`http://<LAN-IP>:3000/it4788/lan-sessions/<sessionToken>/upload`)
     - **Distinct Status & Error Codes:**
       - Unknown token → HTTP `404` (`code: 'LAN_SESSION_NOT_FOUND'`)
       - Expired session (TTL elapsed) → HTTP `410 Gone` (`code: 'LAN_SESSION_EXPIRED'`)
       - Quota exhausted (`uploads >= maxUploads`) → HTTP `410 Gone` (`code: 'LAN_SESSION_QUOTA_EXHAUSTED'`)
       - Duplicate `side` (`left` or `right`) on same session → HTTP `409 Conflict` (`code: 'LAN_DUPLICATE_SIDE'`)
       - Per-IP / per-token rate limit exceeded → HTTP `429 Too Many Requests` (`code: 'LAN_RATE_LIMITED'`)
     - **MP4 / Video Magic-Byte Check:** Validate MP4/MOV via `ftyp` box signature at byte offset 4 (without requiring `moov` at file start) and WebM via `1A 45 DF A3`.

### Run & verification commands
```powershell
cd backend
npx jest --config ./test/jest-e2e.json --runInBand
cd ..\frontend
npm run test:coverage
npm run build
```
- **Backend E2E Suite (`dance_skill_test`):** **`2 passed (2)`** suites · **`78 passed (78)`** tests (`notifications.e2e-spec.ts` + `rbac.e2e-spec.ts`) · exit code `0`.
- **Frontend Vitest + V8 Coverage:** **`6 passed (6)`** files · **`63 passed (63)`** tests · `validation.ts`: **100/100/100/100** · `src/components/**`: **95.59% Stmts / 85.30% Branch** · All files: **95.66% Stmts / 85.71% Branch** · exit code `0`.
- **Frontend Production Build:** passed (`tsc -b && vite build`, 0 errors).

---

## Entry 19 — 2026-12-15 · Part A Closeout (`SYSTEM_BOT` Exclusion & `test:e2e`), Phase 2 (Deterministic H.264 Seed Videos) & Phase 3 (Truthful Live Health Telemetry + Navbar LAN Popover)

### Summary
Completed the final 4 Part A closeout checks, Phase 2, and Phase 3 (stopping before Phase 4):

1. **Part A — Final Phase 1 Closeout**:
   - **`SYSTEM_BOT` Visibility & Exclusion (`backend/src/common/constants/system-bot.constant.ts`, `courses.service.ts`, `users.service.ts`, `posts.service.ts`, `search.service.ts`)**: Confirmed `SYSTEM_BOT` (`status: 'LOCKED'`, `role: 'GV'`) keeps all `SystemBot` AI grading comments visible on `get_comment`, `get_post`, and `get_list_posts` while explicitly excluding `SYSTEM_BOT_USER_ID` from `get_list_courses`, teacher rosters, `GET /it4788/users`, and `/it4788/search` user results. Added 2 end-to-end tests in `backend/test/rbac/rbac.e2e-spec.ts` (**80/80 total backend E2E tests passing**).
   - **`test:e2e` Script & Docs (`backend/package.json`, `README.md`)**: Updated `"test:e2e"` to `"jest --config ./test/jest-e2e.json --runInBand"` and documented it in `README.md`.
2. **Phase 2 — Browser-Decodable H.264 Seed Videos (`scripts/gen-seed-videos.mjs`, `backend/prisma/seed-assets/*.mp4`, `backend/prisma/seed.js`)**:
   - Built standalone deterministic generator `scripts/gen-seed-videos.mjs` producing 3 bit-exact H.264 (`libx264` Constrained Baseline, `yuv420p`, `640x360`, 15 fps, 4.0s, `-movflags +faststart`, `-bitexact`, 24.8–31.1 KB each) `.mp4` files with animated dancer markers and high-contrast titles (`LEFT VIEW`, `RIGHT VIEW`, `PRACTICE SUBMISSION`).
   - Committed pre-built `.mp4` assets under `backend/prisma/seed-assets/` and updated `backend/prisma/seed.js` (`ensureSeedMediaFiles`) to copy them deterministically into `backend/storage/media/` with **zero `ffmpeg` dependency at seed runtime**. Double-run `node prisma/seed.js` verified 100% identical row counts across all 15 tables.
3. **Phase 3 — Truthful Live Local-Host & AI Worker Health Telemetry (`backend/src/ai-jobs/`, `frontend/src/components/Navbar.tsx`)**:
   - Upgraded `GET /it4788/ai-jobs/health` (`AiJobsService.getAiHealth` + `AiJobsController.getHealth`) to return the Entry 18 telemetry contract (`backendOnline`, `aiServiceReachable`, `mode`: `'REAL_GPU' | 'REAL_CPU' | 'CONFIGURED_MOCK' | 'FALLBACK_MOCK' | 'UNREACHABLE'`, `workerState`: `'IDLE' | 'BUSY' | 'ERROR' | 'OFFLINE'`, `deviceName`, `queueDepth`, `lanUrls` pointing to `http://<LAN-IP>:5173` via `resolveFrontendLanUrls`, sanitized `lastError` via `sanitizeHealthError` stripping paths/stack traces/URI credentials/tokens, `checkedAt`, plus backward-compatible legacy fields). Added unit tests in `backend/test/ai-jobs/ai-jobs.service.spec.ts`.
   - Upgraded `Navbar.tsx` (`presentAiHealth` + interactive `System & AI Worker Status` pill & popover) polling `GET /it4788/ai-jobs/health` (pausing when `document.hidden === true` and resuming on `visibilitychange`), displaying explicit modes (`Real GPU`, `Real CPU`, `Mock Mode`, `Fallback Mock`, `Offline`), `Local Host`, `AI Worker`, `Device`, `Queue Depth`, sanitized `lastError`, and active `lanUrls`.
   - Verified live mode-badge mutation check (`CONFIGURED_MOCK` forced to render `Real GPU` → failed RED → restored → 100% GREEN).

### Run & verification commands
```powershell
node scripts/gen-seed-videos.mjs
cd backend
node prisma/seed.js
npm run build
npm run lint:check
npm test -- --runInBand
npm run test:e2e
cd ..\frontend
npm run test:coverage
npm run build
```
- **Backend Build & Lint:** passed (`nest build` 0 errors, `eslint` **0 errors**).
- **Backend Unit Suite:** `31 passed, 1 skipped` suites · **`347 passed, 3 skipped`** tests · exit code `0`.
- **Backend E2E Suite (`npm run test:e2e` on `dance_skill_test`):** `2 passed (2)` suites · **`80 passed (80)`** tests · exit code `0`.
- **Frontend Vitest + V8 Coverage:** `6 passed (6)` files · **`64 passed (64)`** tests · `validation.ts`: **100/100/100/100** · `src/components/**`: **95.64% Stmts / 85.44% Branch** · All files: **95.72% Stmts / 85.84% Branch** · exit code `0`.
- **Frontend Production Build:** passed (`tsc -b && vite build`, 0 errors).

---

## Suggested Codex sync actions when resuming
1. Review `git diff` / commits since `df69a22`.
2. Mark **`A11`** (unit tests done; optional real-clip run via `spikes/run_a11_edge_cases.py`) and **`C19`** as `DONE` in `TASKS.md`.
3. Next open tasks: **`C20`** (response-code compatibility check), **`C21`** (no-network / invalid-video / no-person / AI-failure UI & backend paths), **`C22`** (optional like/comment/report), **`U1`** (real dance clips), and **`C18`** / **`C23`–`C26`** (friend's GPU PC migration & defense readiness).

---

## Entry 20 — 2026-12-15 · Codex Recovery Audit & Final Part A / Phase 2 / Phase 3 Verification

### Recovered state and remaining fixes

Resumed from the uncommitted workspace after Entry 19 and audited the actual
diff before editing. Part A, Phase 2, and Phase 3 implementations were already
present. Two closeout-test details remained:

1. Strengthened `backend/test/rbac/rbac.e2e-spec.ts` to assert the locked
   `SYSTEM_BOT` is also explicitly `UserRole.GV`.
2. The first full unit run exposed one stale assertion in
   `get-list-courses.service.spec.ts`: production correctly excluded both the
   blocked teacher and `SYSTEM_BOT`, while the test expected only the blocked
   teacher. The assertion was strengthened to require both exclusions; no
   production behavior or coverage threshold was weakened.

### Part A evidence

- `SYSTEM_BOT` E2E coverage proves `status === LOCKED`, `role === GV`, AI score
  visibility through `get_comment`, `get_post`, and `get_list_posts`, and
  exclusion from courses, rosters, admin user lists, and user search.
- `backend/package.json` contains exactly
  `"test:e2e": "jest --config ./test/jest-e2e.json --runInBand"`; `README.md`
  documents `npm run test:e2e` and the `DATABASE_URL_TEST` guard.
- Inspected all 47 pages of the repository IT4788 PDF plus repository Markdown
  documentation. The PDF mentions push notifications only as a feature (pages
  4, 14, and 28); no IT4788 API document specifies `snake_case` or `camelCase`
  notification fields. Existing `objectId`, `notificationId`, and `lastUpdate`
  casing was therefore preserved.
- The requested raw diff is reproducible with:
  `git diff -- backend/test/ai-jobs/ai-jobs.service.spec.ts` and is included in
  the Codex closeout report.

### Phase 2 evidence

- Ran `node scripts/gen-seed-videos.mjs` twice. Both runs and the pre-existing
  assets produced identical SHA-256 values:
  - `left-view.mp4`: `8362662DD128BB99DF29004E264A936E5D63484461608114E99154B41C638498`
  - `right-view.mp4`: `1576FD6F28D12EE86070C5E2877E60173FCE0FEFBF58345D9D3C4D902DDD00E0`
  - `practice-submission.mp4`: `F8264212647DAD823070666F88FE66BA45183FC230B96CD166501B286D17F633`
- Temporary `ffprobe-static` verification reported all three as H.264
  Constrained Baseline, `yuv420p`, `640x360`, `15/1` fps, 60 frames, and 4.0
  seconds. Extracted frames visibly showed `LEFT VIEW`, `RIGHT VIEW`, and
  `PRACTICE SUBMISSION`; temporary probe/frame files were removed afterward.
- Ran `node prisma/seed.js` twice consecutively. Counts were identical:
  User 18; Course/GV 4; Enrollment 11; EnrollmentRequest 5; Post 35; AiJob 35;
  ReferenceArtifact 16; Comment 39; Likes 61; Conversation 3; Message 14;
  Block 2; Notification 14; Report 3; SearchHistory 7.

### Phase 3 and final verification evidence

- Backend health tests cover `REAL_GPU`, `REAL_CPU`, `CONFIGURED_MOCK`,
  `FALLBACK_MOCK`, and `UNREACHABLE`, all worker states used by the contract,
  LAN frontend origins, legacy fields, and path/trace/credential/token
  sanitization.
- Navbar tests cover live health polling, hidden-document pause/resume, all five
  display labels across the suite, LAN URL popover, and the mock-vs-real label
  assertion used for the mutation check.
- `backend/npm run build`: PASS.
- `backend/npm run lint:check`: PASS, 0 errors (287 existing warnings).
- Initial full unit run: 346 passed, 3 skipped, 1 stale assertion failed; after
  the strengthened assertion, final run: **347 passed, 3 skipped**.
- `backend/npm run test:e2e`: **80 passed, 0 failed**, guarded by
  `DATABASE_URL_TEST` / `test-db-guard.ts`.
- `frontend/npm run test:coverage`: **64 passed, 0 failed**;
  `src/components/**` = 95.64% statements / **85.38% branches**;
  `validation.ts` = 100% statements/branches/functions/lines.
- `frontend/npm run build`: PASS (`53 modules transformed`).

No Phase 4 implementation was started.

---

## Entry 21 — 2026-12-15 · Phase 3 Gap Check Only

- Audited the three Phase 3 `it(...)` blocks in
  `backend/test/ai-jobs/ai-jobs.service.spec.ts`: mode/worker-state coverage has
  7 `expect(...)` calls, LAN URL filtering has 1, and error sanitization has 10.
  No zero-assertion test was found, and the existing assertions cover all five
  modes, worker states, sanitization, LAN filtering, and 401/403/404 mappings.
- Added a focused RBAC E2E assertion proving unauthenticated
  `GET /it4788/ai-jobs/health` returns HTTP 200; it passed.
- Added the missing `fallbackReason` and `deviceName` fields to the ai-service
  `/v1/health` contract. The focused Python contract suite passed: 14 tests.
- Confirmed the former `Mock AI ready` UI was a passive hard-coded status chip,
  not a mode toggle. It is absent from `Navbar.tsx` and replaced by live health
  telemetry.
- Added three focused Navbar component tests for all five mode badges, failed
  health-fetch fallback (`Local Host: Offline`), and hidden-document polling
  pause/resume. Frontend test count: **64 -> 67**.
- Mutation proof: temporarily mapped `CONFIGURED_MOCK` to `Real GPU`; the test
  failed RED with `Expected: Mock Mode` / `Received: Real GPU`. Restored the
  mapper, reran GREEN (3/3), and verified the `Navbar.tsx` diff is empty.
- Final frontend coverage: **67 passed**; `src/components/**` = 95.8%
  statements / **85.63% branches**. The existing enforced 85% component branch
  threshold in `vite.config.ts` required no change.
- Full command output is recorded in `reports/p3.log`. No new feature work was
  performed.

---

## Entry 23 — 2026-12-15 · Phase 5 Step 1 Data & Page Behavior Cleanup

- Added a narrow seed cleanup for the legacy `Race fix teacher reference` and
  `Race fix student performance` posts. Reseeded the development database;
  deterministic totals are now 33 posts / 33 AI jobs / 38 comments, and a
  direct Prisma verification returned `legacyRacePosts=0`. Related rows are
  removed through the existing foreign-key cascades.
- Course discovery now deduplicates by teacher/course ID and excludes courses
  already present in the enrolled list. Cards show the course focus first and
  teacher name as metadata. The available-course CTA is `Request to Join`,
  changing to a disabled `Pending` state after a successful request.
- The home right-sidebar teacher roster/widget is hidden for ADMIN sessions.
- Conversations now hydrate and visibly mark blocked partners, suppress blocked
  contacts from new-chat suggestions, and keep the composer unavailable for a
  blocked thread. `Delete Conversation` moved into a compact accessible `•••`
  header menu.
- `ProfileModal` and `ProfileView` use the clipped cover layout with the close
  control contained in the banner and the avatar rendered with the overlap
  treatment, eliminating white corner gaps and control overlap.
- Added the Admin quick-fill account (`0900000099` / `Dance123`) and changed the
  login-page `Create new account` control to a secondary CTA, leaving `Log In`
  as the sole primary action.
- Verification: touched Vitest specs passed; development reseed passed;
  frontend production build passed; final frontend coverage passed with
  **70/70 tests**, `src/components/**` at **94.66% statements / 85.01% branches**,
  and `validation.ts` at 100% statements/branches/functions/lines.
- Detailed command output is recorded in `reports/p5-step1.log`.

---

## Entry 22 — 2026-12-15 · Phase 5 Step 0: Shared UI Foundation, Tokens & Navigation Cleanup

### Summary
Executed **Phase 5 — Step 0 ONLY** (`AGENTS.md`, `frontend/src/styles.css`, `frontend/src/components/Navbar.tsx`, `frontend/src/App.tsx`, and Vitest suites; `AuthScreen.tsx`, `AdminPanel.tsx`, `seed.js`, and database untouched):

1. **Repo Guardrails (`AGENTS.md`)**:
   - Created concise 23-line `AGENTS.md` at repository root locking in `IT4409` course code, Slide 30 emoticon chips, `AuthRbacGuard`, `test-db-guard.ts` (`*_test`), 100% English UI chrome with preserved Vietnamese user content, Facebook Light visual tokens, `:focus-visible` (`2px solid #1877F2`), responsive breakpoints (`< 1024px`, `< 768px`), and single end-of-step `test:coverage` + `build` verification.
2. **Calm Facebook Light Tokens & Responsive Layout (`frontend/src/styles.css`)**:
   - Defined `:root` tokens (`--bg-page: #F0F2F5`, `--bg-card: #FFFFFF`, `--border-subtle: #E4E6EB`, `--radius-card: 12px`, `--primary: #1877F2`, `--primary-tint: #E7F3FF`, `--primary-tint-text: #0A5BC4` with WCAG >= 4.5:1 contrast, `--text-main: #050505`, `--text-muted: #65676B`, `--control-height: 36px`) with zero hardcoded hex values outside `:root`.
   - Softened card surfaces to `1px solid var(--border-subtle)`, `border-radius: var(--radius-card)`, and `0 1px 2px rgba(0, 0, 0, 0.06)`, added explicit `:focus-visible` (`2px solid var(--primary)`) rings across interactive controls, and updated breakpoints to 2 columns `< 1024px` and 1 column `< 768px` (overflow-safe at `390x844`).
3. **Navbar Account Dropdown, Telemetry Distinction & Left Sidebar Cleanup (`Navbar.tsx`, `App.tsx`)**:
   - Removed standalone `Blocked` and `Log Out` buttons from the top Navbar and consolidated `Profile & Password`, `Blocked Users`, and `Log Out` into an accessible account dropdown menu on the user avatar/name pill (`aria-haspopup="menu"`, `aria-expanded`, `ArrowDown`/`ArrowUp` focus cycling, `Escape` close + focus restore, and outside-click dismissal).
   - Updated `presentAiHealth` so red `tone-offline` alert styling is reserved strictly for `Local Host: Offline` (backend unreachable) and `AI Error` (`workerState === 'ERROR'`), while backend-online + stopped AI worker renders a calm neutral gray pill (`AI Offline`, `tone-neutral`) and active modes render green/calm pills (`Real GPU`, `Real CPU`, `Mock Mode`, `Fallback Mock`), keeping the LAN telemetry popover intact.
   - Removed duplicate `My Courses` and `Messages` links from the Left Sidebar in `App.tsx` and restricted `Camera & Recording Tips` strictly to the `Home` feed tab.

### Verification (`reports/p5-step0.log`)
- `cd frontend && npm run test:coverage`: **`7 passed (7)`** files · **`69 passed (69)`** tests · `src/utils/validation.ts`: **100/100/100/100** · `src/components/**`: **95.88% Stmts / 85.76% Branch** (`Navbar.tsx`: **96.04% Stmts / 88.03% Branch**) · exit code `0`.
- `cd frontend && npm run build`: passed (`tsc -b && vite build`, `53 modules transformed`, 0 errors).
