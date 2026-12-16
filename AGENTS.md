# Project Rules & Guardrails (`IT4409` Dance Skill System)

## 1. Domain, Course Code & Protected Invariants
- **Course code:** `IT4409`. Keep all `IT4409` labels, Slide 30 emoticon chips (`:)`, `:D`, `<3`, `;)`, `:P`, `^_^`), RBAC guards (`AuthRbacGuard`, `@Public()`, `@Roles(...)`), and `backend/test/helpers/test-db-guard.ts` (`*_test` isolated database/schema guard) strictly intact.
- **Language rule:** Render all UI chrome, labels, badges, buttons, and validation/error messages in natural English. Preserve seeded and user-generated Vietnamese content (display names, lesson titles, hashtags, and search fixtures) untouched.

## 2. Facebook Light Visual Tokens & Accessibility
- Centralize all colors in `:root` inside `frontend/src/styles.css` (no hardcoded hex values in TSX or component CSS rules):
  - `--bg-page: #F0F2F5`
  - `--bg-card: #FFFFFF`
  - `--border-subtle: #E4E6EB` (`1px solid #E4E6EB` on cards)
  - `--radius-card: 12px`
  - `--primary: #1877F2`
  - `--primary-tint: #E7F3FF` paired with `--primary-tint-text: #0A5BC4` (WCAG contrast >= 4.5:1)
  - `--text-main: #050505`
  - `--text-muted: #65676B`
  - `--control-height: 36px`
- **Focus visibility:** Never remove focus outlines without providing an explicit `:focus-visible` ring (`2px solid #1877F2`).
- **Responsive layout:** Collapse 3-column shell to 2 columns below `1024px` and 1 column below `768px` with zero horizontal overflow at `390x844`.

## 3. Verification Discipline
- Run targeted spec files while iterating; run full `npm run test:coverage` and `npm run build` **once** at the end of each step.
- Maintain enforced V8 coverage thresholds (`src/utils/validation.ts` 100%, `src/components/**` >= 85% statements & branches).
