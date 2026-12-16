# Web Automated Verification Summary

**Baseline:** `checkpoint/web-final-verified` (`c898c22`)  
**Isolated Test Schema:** `dance_skill_test` (enforced by `backend/test/helpers/test-db-guard.ts`)

## Automated Test & Build Results

| Layer / Suite | Command | Result | Coverage / Build |
|---|---|---|---|
| **Backend Unit & Build** | `npm run test:cov -- --runInBand` & `npm run build` | **409 passed**, 0 failed, **3 skipped** (1 suite + 2 Cloudinary) | `nest build` **PASSED** |
| **Backend Database E2E** | `npm run test:e2e` | **87 passed** (3 suites: `business-rules`, `rbac`, `notifications`), 0 failed | Isolated `dance_skill_test` schema |
| **Frontend Unit & Coverage** | `npm run test:coverage` & `npm run build` | **85 passed** (8 files), 0 failed | `src/utils/validation.ts`: **100%** (all metrics); `src/components/**`: **94.63%** Stmts / **85.34%** Branch; `vite build` **PASSED** |
| **AI Service (Local)** | `pytest -v` | **50 passed**, 0 failed | Mock/synthetic paths; `10.0s` min-duration default |
| **AI Service (Colab Standalone)** | `pytest -v -k "not canonical_seed_pose and not seed_artifacts_js"` | **48 passed**, 2 cross-repo tests deselected | Verified on Colab A100 runtime |

## Known Limitations

- Vietnamese keyword search supports case-insensitive, order-independent matching, but not accent-insensitive matching.
- `Practice Again` status depends on positive evidence from loaded submissions.
- `SearchService` (Elasticsearch) and `AiJobsService` are mocked in E2E suites.
