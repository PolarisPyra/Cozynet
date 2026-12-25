# Cozynet / Diana Agent Guidelines

Monorepo with `backend/` (Diana, Go + PostgreSQL arcade server) and `frontend/` (Cozynet, Hono API + React SPA).
See `CLAUDE.md`, `backend/CLAUDE.md`, and `frontend/CLAUDE.md` for deployment and infrastructure details.

## Repo & Engineering Rules

- **Trunk-based development & commits**: `main` is the single trunk and auto-deploys on every push (diffed from the last `YY.M.N` release tag, backend before frontend; there are no PRs or manual deploys). Keep `main` green and deployable with small, tested commits, and gate unfinished or `n-0` features behind DB version policies/role toggles rather than long-lived branches. Commit messages must follow Conventional Commits (`feat(scope): ...`, `fix(ui): ...`, `docs: ...`).
- **Privacy**: Public repo. Never commit hostnames, IPs, domains, or secrets.
- **Database**: All DDL lives in `backend/internal/db/migrations/` (goose). Never store JSON/JSONB when relational tables fit.
- **SQL check**: After changing migrations or SQL in `frontend/src/server/`, run `cd frontend && DATABASE_URL=... pnpm run check:sql` against a migrated database (must stay at 0 failures).
- **Client/server bundle hygiene**: Shared modules imported by `frontend/src/server/` (such as `permissions.ts`, `idac-versions.ts`, `rbac.ts`) must stay pure TypeScript with zero imports of `constants.ts` or Vite `env.*`.

## Frontend UI & Design Rules

Cozynet uses Material 3 Expressive tokens in `frontend/src/index.css` across multiple themes (light, dark, OLED, Rose Pine, Gruvbox, monochrome). Follow these rules on every UI change.

### Colors & Surfaces

- **Use M3 semantic tokens, never raw grays**: Prefer `bg-surface-container-lowest`, `bg-surface-container-low`, `bg-surface-container`, `bg-surface-container-high`, `bg-surface-container-highest`, `text-on-surface`, `text-on-surface-variant`, `bg-primary` / `text-on-primary`, `bg-secondary-container` / `text-on-secondary-container`, `bg-error-container` / `text-on-error-container`, `border-outline`, and `border-outline-variant`.
- **Single-shade table containers**: Tables must sit on one continuous `bg-surface-container-low rounded-[28px]` surface. Never nest `<Table>` inside a second `bg-surface-container` box. If an outer scroll or viewport-measurement wrapper is needed, put `bg-surface-container-low rounded-[28px]` on the outer div and pass `containerClassName="rounded-none bg-transparent"` to `<Table>`.
- **Card surface hierarchy**: Top-level page cards use `bg-surface-container rounded-[24px]`; dialog cards use `bg-surface-container rounded-[20px]`; nested inset wells inside cards use `bg-surface-container-low rounded-[14px]` or `rounded-[16px]`.
- **High-contrast status colors (never translucent color-on-color)**: Never use low-opacity tinted fills with brighter text of the same hue (e.g., `bg-amber-500/20 text-amber-300`, `bg-sky-500/20 text-sky-300`, `bg-violet-500/20 text-violet-300`, `bg-primary/20 text-primary`, `bg-warning/15 text-warning`). Use solid M3 semantic fills (`bg-primary text-on-primary`, `bg-surface-container-highest text-on-surface-variant`, `bg-secondary-container text-on-secondary-container`) or solid deep high-contrast shades with crisp white text (`bg-blue-900 border-blue-700/80 text-white`, `bg-red-900 border-red-700/80 text-white`, `bg-amber-900 border-amber-700/80 text-white`, `bg-violet-900 border-violet-700/80 text-white`). Avoid bright mid-tones like `bg-red-700` with white text.

### Typography

- **Font families**: Use `font-display` (Figtree) for page/card/section titles and table headers, default `font-sans` (Figtree) for body copy and controls, and `font-mono tabular-nums` (JetBrains Mono) for IDs, serials, PCBIDs, access codes, ROM numbers, counts, and timestamps.
- **Type scale**:
  - Card titles: `font-display text-base font-semibold leading-tight` (page) or `text-sm font-semibold` (dialogs/dense cards).
  - Table headers: `text-[11px] font-bold uppercase tracking-[0.06em]` (built into `TableHead`).
  - Field labels & secondary descriptions: `text-xs font-medium text-on-surface-variant` (helper text `text-[11px]`).
  - Single-line labels inside pills and buttons: always add `leading-none` so text sits dead-center vertically.

### Spacing, Radii & Alignment

- **Page and card rhythm**:
  - `<Body size="wide">` uses `gap-3.5` or `gap-4`.
  - Page cards use `p-5 space-y-4`; dialog sections use `p-4 space-y-3` or `space-y-3.5`.
  - Form field label-to-control spacing is `space-y-1.5`; form grids use `gap-3` (dialogs) or `gap-4` (page cards).
- **Radius scale**:
  - Tables & large containers: `rounded-[28px]`
  - Page cards: `rounded-[24px]`
  - Dialog cards & popovers: `rounded-[20px]`
  - Inset panels, inputs & select triggers: `rounded-[14px]` or `rounded-[16px]`
  - Buttons, tabs, filter selects, search bars, and pills: `rounded-full`
  - Checkboxes: `rounded-[5px]`
- **Icon & label vertical centering**: Every icon next to text must include `shrink-0` and match the control size (`size-3.5` inside `sm` buttons/pills, `size-4` inside standard controls). Use `items-center` on flex rows, `leading-none` on single-line labels, and `leading-tight` on two-line header/switch blocks.
- **Stay inside card bounds**: Flex children with variable text (usernames, game titles, handles) must use `min-w-0` and `truncate` so action buttons and pills never overflow card edges.

### Components & Interaction

- **Toolbars**: Keep table toolbars uniform and uncluttered: search input (`h-9 rounded-full text-xs`), compact filter `<SelectTrigger size="sm" className="h-9 rounded-full text-xs">`, a ghost `Clear` button only when filters are active, and page action buttons (`h-9 text-xs`). Do not add redundant summary count pills to the toolbar.
- **Table pagination & uniform row heights**: Every data table page must be paginated with `<Pagination>` from `@/app/shared/components/common/pagination`; never render unbounded row lists. For client-side tables, use `useViewportTable` + `usePagination` (attaching `containerRef` to the outer `bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]` wrapper and passing active search/filter/sort state as `resetDeps` so filter changes reset to page 1). For server-paginated tables, pass `limit`/`offset` and reset `page` to `1` on filter changes. All data rows must stay the same height across all breakpoints (`[&_tbody_tr]:h-[var(--table-row-height,3.375rem)]`), with single-line `truncate` cell text and `flex-nowrap` badge groups so rows never stretch unevenly.
- **Vertical scanline alignment (no ragged sub-columns)**: Never place secondary pills, badges, or indicators directly after variable-width text or variable-width pills inside the same table cell, because varying label widths create ragged horizontal stagger down the table. Either put secondary attributes in their own dedicated `<TableHead>` / `<TableCell>` column (preferred) or give the leading element a shared fixed/minimum track width (`min-w-[...]` + `justify-center`, plus a reserved placeholder for optional icons or carets) so subsequent items align on a single vertical scanline across every row.
- **Tabs**: Keep tab labels short and scannable (no parenthetical subtitles). Make peer `TabsList` selectors symmetrical with equal-width columns (`inline-grid grid-cols-N` or `grid w-full grid-cols-N`) and `w-full` on each `TabsTrigger` so there is no dead gap at the end of the pill track.
- **Status & table pills**: Keep small status pills text-only (no icons inside small pills). When showing paired status pills (such as `Web Gated` / `Cab Gated`), give them a shared `min-w` so widths match cleanly. Maintain a strictly monotonic table elevation ladder across all themes: `bg-surface-container-low` table container -> `bg-surface-container-high/55` resting row -> `group-hover/row:bg-surface-container-high` hovered row -> `bg-surface-container-highest` or `bg-secondary-container` pills so neutral pills always sit cleanly above both resting and hovered rows without looking recessed or blending in.
- **Checkboxes in tables**: Unchecked checkboxes must use `bg-surface-container-low` with a visible `border-[1.5px] border-outline/70` outline so they remain distinct when hovering a table row. Always pass `data-state={selected ? "selected" : undefined}` on selectable `<TableRow>` elements.
- **Dropdowns over manual numbers**: Whenever valid options are known (such as game internal versions or ROM version cutoffs), render a named `<Select>` dropdown instead of a raw numeric input, with a `Custom...` fallback item if arbitrary values may be needed.
- **Scrollable Select menus**: Keep `SelectContent` single-scroll (`overflow-hidden flex flex-col`, scrolling only on `SelectPrimitive.Viewport` with no gaps between items and pointer-event guards during wheel scrolling) so long lists never bounce or jump highlight while scrolling.
