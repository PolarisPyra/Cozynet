# Cozynet / Diana Agent Guidelines

Monorepo with `backend/` (Diana, Go + PostgreSQL arcade server) and `frontend/` (Cozynet, Hono API + React SPA).
See `CLAUDE.md`, `backend/CLAUDE.md`, and `frontend/CLAUDE.md` for deployment and infrastructure details.

## Repo & Engineering Rules

- **Commits**: Conventional Commits (`feat(scope): ...`, `fix(ui): ...`, `docs: ...`). Push directly to `main`; there are no PRs.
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
- **High-contrast status colors**: Any custom filled pill or badge with white text must use deep, high-contrast shades (for example `bg-blue-900 border-blue-700/80 text-white` or `bg-red-900 border-red-700/80 text-white`) so text remains crisp on dark, OLED, and light themes. Avoid bright mid-tones like `bg-red-700` with white text.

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
- **Tabs**: Keep tab labels short and scannable (no parenthetical subtitles). For 2 to 3 peer tabs, make `TabsList` symmetrical with `inline-grid grid-cols-N` and `w-full` on each `TabsTrigger`.
- **Status pills**: Keep small status pills text-only (no icons inside small pills). When showing paired status pills (such as `Web Gated` / `Cab Gated`), give them a shared `min-w` so widths match cleanly.
- **Checkboxes in tables**: Unchecked checkboxes must use `bg-surface-container-low` with a visible `border-[1.5px] border-outline/70` outline so they remain distinct when hovering a table row (`bg-surface-container-highest`). Always pass `data-state={selected ? "selected" : undefined}` on selectable `<TableRow>` elements.
- **Dropdowns over manual numbers**: Whenever valid options are known (such as game internal versions or ROM version cutoffs), render a named `<Select>` dropdown instead of a raw numeric input, with a `Custom...` fallback item if arbitrary values may be needed.
- **Scrollable Select menus**: Keep `SelectContent` single-scroll (`overflow-hidden flex flex-col`, scrolling only on `SelectPrimitive.Viewport` with no gaps between items and pointer-event guards during wheel scrolling) so long lists never bounce or jump highlight while scrolling.
