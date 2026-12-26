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

Cozynet uses an internal Material 3 Expressive design system (`frontend/src/design-system/`) and canonical React component library (`frontend/src/components/primitives/`, `frontend/src/components/composed/`, `frontend/src/components/hooks/`) across five themes (`Default` light/dark, `OLED black` dark-only, `Rosé Pine` Dawn/Main, `Gruvbox` light/dark, and `Cobalt2` light/dark) and six optional accent overrides (`violet`, `rose`, `amber`, `emerald`, `cobalt`, `mono`). Follow these rules on every UI change.

### Viewport-Fitted Layout

- **Fixed-viewport desktop canvas (no page scroll on `lg+`)**: `<Container>` locks the desktop viewport with `lg:overflow-hidden`. Every page must fill the full height of `<Body>` (`flex min-h-0 flex-1 flex-col`) from header to bottom edge without leaving dead vertical voids or forcing outer page scrolling on desktop viewports.
- **Flex chain discipline**: Preserve `min-h-0 flex-1` through every intermediate wrapper down to the primary content region, including `<Tabs className="flex min-h-0 w-full flex-1 flex-col">` and active `<TabsContent className="mt-0 min-h-0 flex-1 flex-col data-[state=active]:flex">`. Mark headers, toolbars, filter strips, tab bars, summary strips, and footer/pagination bars `shrink-0` so chrome stays anchored while the main content fills all remaining height.
- **Dynamic viewport fitting over scrolling**:
  - **Data tables**: Measure the table container with `useViewportTable` (`containerRef` on `bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]`) and paginate with `usePagination` + `<Pagination>` so rows fit the exact available height without vertical scrolling. Never hardcode fixed heights like `min-h-[540px]` on table panels.
  - **Card grids**: For variable-length collections, measure the container with `useViewportGrid` (applying `gridStyle` to `grid min-h-0 flex-1`) and paginate with `usePagination` + `<Pagination>`. For small fixed card sets that fit on a single screen, use `grid min-h-full lg:auto-rows-fr` with `flex h-full flex-col justify-between` cards so rows expand evenly to fill the viewport.
  - **Multi-section workspaces (forms + lists)**: Split horizontally on wide screens (`xl:grid-cols-12` with `min-h-0 flex-1`) so editors and paginated card lists coexist side by side without pushing content below the fold. Keep `overflow-y-auto` only as a safety fallback on inner panes so cramped viewports never clip controls.

### Colors, Themes & Surfaces

- **Theme & accent consistency**: Every theme defines its own Material 3 surface ladder, ink tokens, semantic roles, and tonal status roles in `frontend/src/design-system/themes/` (mapped into Tailwind via `frontend/src/design-system/tokens/theme-mapping.css`) while preserving each theme's core identity. Never break cross-theme readability by hardcoding raw hex values or Tailwind gray/color utilities for chrome, surfaces, or badges.
- **OLED black theme**: Keep `--md-surface`, `--md-surface-dim`, and `--md-surface-container-lowest` at pure `#000000` for true pixel-off contrast, while deriving elevated containers (`--md-shell`, `--md-surface-container-low` through `--md-surface-container-highest`, `--md-outline-variant`) via subtle `color-mix()` tinting from `--md-primary` so surfaces harmonize with any selected accent (and collapse to neutral monochrome under `data-accent="mono"`).
- **Monotonic M3 surface tokens**: Use `bg-surface-container-lowest`, `bg-surface-container-low`, `bg-surface-container`, `bg-surface-container-high`, `bg-surface-container-highest`, `text-on-surface`, `text-on-surface-variant`, `bg-primary` / `text-on-primary`, `bg-primary-container` / `text-on-primary-container`, `bg-secondary-container` / `text-on-secondary-container`, `bg-error-container` / `text-on-error-container`, `border-outline`, and `border-outline-variant`. Maintain a strictly monotonic elevation progression across all themes from `surface` -> `surface-container-low` -> `surface-container` -> `surface-container-high` -> `surface-container-highest`.
- **Single-shade table containers**: Tables must sit on one continuous `bg-surface-container-low rounded-[28px]` surface. Never nest `<Table>` inside a second `bg-surface-container` box. If an outer scroll or viewport-measurement wrapper is needed, put `bg-surface-container-low rounded-[28px]` on the outer div and pass `containerClassName="rounded-none bg-transparent"` to `<Table>`.
- **Card surface hierarchy**: Top-level page cards use `bg-surface-container rounded-[24px]`; dialog cards use `bg-surface-container rounded-[20px]`; nested inset wells inside cards use `bg-surface-container-low rounded-[14px]` or `rounded-[16px]`.
- **Material 3 tonal status tokens (never translucent color-on-color or raw Tailwind hues)**: Never use low-opacity tinted fills with brighter text of the same hue (e.g., `bg-amber-500/20 text-amber-300`, `bg-primary/20 text-primary`, `bg-warning/15 text-warning`) or hardcoded Tailwind `bg-blue-900`/`bg-red-900` pills. Always use the tokenized M3 tonal pairs (`bg-tone-info text-on-tone-info`, `bg-tone-danger text-on-tone-danger`, `bg-tone-warning text-on-tone-warning`, `bg-tone-accent text-on-tone-accent`, `bg-tone-success text-on-tone-success`) with `border-transparent`, or standard M3 semantic fills (`bg-primary text-on-primary`, `bg-secondary-container text-on-secondary-container`, `bg-surface-container-highest text-on-surface-variant`). These tokens provide high-contrast pastel-with-dark-ink fills in dark/OLED themes and deep-container-with-light-ink fills in light themes.
- **Tonal state layers (no `hover:brightness-*`)**: Apply `.m3-state-layer` (8% `currentColor` hover overlay, 12% active overlay) on filled buttons, tonal controls, and interactive chips instead of `hover:brightness-*`.

### Typography

- **Font families**: Use `font-display` (Roboto Flex) for page/card/section titles and table headers, default `font-sans` (Roboto) for body copy and controls, and `font-mono tabular-nums` (JetBrains Mono) for IDs, serials, PCBIDs, access codes, ROM numbers, counts, and timestamps.
- **Type scale**:
  - Card titles: `font-display text-base font-semibold leading-tight` (page) or `text-sm font-semibold` (dialogs/dense cards).
  - Table headers: `text-[11px] font-bold uppercase tracking-[0.06em]` (built into `TableHead`).
  - Field labels & secondary descriptions: `text-xs font-medium text-on-surface-variant` (helper text `text-[11px]`).
  - Single-line labels inside non-truncated pills and buttons: use `leading-none` so text sits dead-center vertically. Never combine `truncate` (`overflow: hidden`) with `leading-none` (`line-height: 1`), because descenders (`g`, `p`, `q`, `y`) clip at the bottom edge; use `leading-snug` on truncated single-line text.

### Spacing, Radii & Alignment

- **Page and card rhythm**:
  - `<Body size="wide">` uses `gap-3.5` or `gap-4`.
  - Page cards use `p-5 space-y-4` (or `flex h-full flex-col justify-between gap-3.5 p-4 xl:p-5` in stretched viewport grids); dialog sections use `p-4 space-y-3` or `space-y-3.5`.
  - Form field label-to-control spacing is `space-y-1.5`; form grids use `gap-3` (dialogs) or `gap-4` (page cards).
- **Radius scale**:
  - Tables & large containers: `rounded-[28px]`
  - Page cards & floating toasts: `rounded-[24px]`
  - Dialog cards & popovers: `rounded-[20px]`
  - Inset panels, inputs & select triggers: `rounded-[14px]` or `rounded-[16px]`
  - Filter chips: `rounded-[10px]`
  - Buttons, tabs, filter selects, search bars, and pills: `rounded-full`
  - Checkboxes: `rounded-[5px]`
- **Icon & label vertical centering**: Use our canonical Material Symbols Rounded icon library (`@/components/icons`, 24px optical-size SVG paths generated from `@iconify-json/material-symbols`) across all UI controls. Every icon next to text must include `shrink-0` and match the control size (`size-3.5` inside `sm` buttons/chips/pills, `size-4` inside standard controls). Use `items-center` on flex rows, `leading-snug` on truncated labels, `leading-none` on non-truncated pill/button labels, and `leading-tight` on two-line header/switch blocks.
- **Stay inside card bounds**: Flex children with variable text (usernames, game titles, handles) must use `min-w-0` and `truncate` so action buttons and pills never overflow card edges.

### Components & Interaction

- **Toolbars**: Keep table toolbars uniform and uncluttered (`shrink-0`): search input (`h-9 rounded-full text-xs`), compact filter `<SelectTrigger size="sm" className="h-9 rounded-full text-xs">`, a ghost `Clear` button only when filters are active, and page action buttons (`h-9 text-xs`). Do not add redundant summary count pills to the toolbar.
- **Table pagination & uniform row heights**: Every data table page must be paginated with `<Pagination>` from `@/app/shared/components/common/pagination`; never render unbounded row lists. For client-side tables, use `useViewportTable` + `usePagination` (attaching `containerRef` to the outer `bg-surface-container-low flex min-h-0 flex-1 flex-col overflow-hidden rounded-[28px]` wrapper and passing active search/filter/sort state as `resetDeps` so filter changes reset to page 1). For server-paginated tables, pass `limit`/`offset` and reset `page` to `1` on filter changes. All data rows must stay the same height across all breakpoints (`[&_tbody_tr]:h-[var(--table-row-height,3.375rem)]`), with single-line `truncate` cell text and `flex-nowrap` badge groups so rows never stretch unevenly.
- **Vertical scanline alignment (no ragged sub-columns)**: Never place secondary pills, badges, or indicators directly after variable-width text or variable-width pills inside the same table cell, because varying label widths create ragged horizontal stagger down the table. Either put secondary attributes in their own dedicated `<TableHead>` / `<TableCell>` column (preferred) or give the leading element a shared fixed/minimum track width (`min-w-[...]` + `justify-center`, plus a reserved placeholder for optional icons or carets) so subsequent items align on a single vertical scanline across every row.
- **Filter chips over checkbox pills**: For multi-select option toggles and boolean filters (role pickers, access scopes, list filters), use `<FilterChip>` (`@/components/primitives/filter-chip`) with Material Symbols icons (`@/components/icons`) instead of nesting `<Checkbox>` inside pills. Unselected chips are outlined (`border-outline-variant/80`); selected chips switch to a borderless tonal fill (`bg-secondary-container text-on-secondary-container` or a tonal token pair via `selectedClassName`), apply `.m3-state-layer`, and replace their leading icon with `CheckIcon`.
- **Canonical radial indicators**: Every radio button, select menu item, dropdown radio item, and command picker must consume `<RadioIndicator>` (`@/components/primitives/radio-indicator`, also exported as `MenuRadioIndicator`) rather than hand-rolling border/ring circles.
- **Toasts & floating notices**: Render toasts as borderless M3 elevated cards (`bg-surface-container-high`, `rounded-[24px]`, layered shadow, no harsh outer border) with circular status/icon badges (`bg-primary-container` or `bg-tone-*`) and concise single-line copy.
- **Tabs**: Keep tab labels short and scannable (no parenthetical subtitles). Make peer `TabsList` selectors symmetrical with equal-width columns (`inline-grid grid-cols-N` or `grid w-full grid-cols-N`) and `w-full` on each `TabsTrigger` so there is no dead gap at the end of the pill track.
- **Status & table pills**: Keep small status pills text-only (no icons inside small pills). When showing paired status pills (such as `Web Gated` / `Cab Gated`), give them a shared `min-w` so widths match cleanly. Maintain a strictly monotonic table elevation ladder across all themes: `bg-surface-container-low` table container -> `bg-surface-container-high/55` resting row -> `group-hover/row:bg-surface-container-high` hovered row -> `bg-surface-container-highest` or `bg-secondary-container` pills so neutral pills always sit cleanly above both resting and hovered rows without looking recessed or blending in.
- **Checkboxes in tables**: Unchecked checkboxes must use `bg-surface-container-low` with a visible `border-[1.5px] border-outline/70` outline so they remain distinct when hovering a table row. Always pass `data-state={selected ? "selected" : undefined}` on selectable `<TableRow>` elements.
- **Dropdowns over manual numbers**: Whenever valid options are known (such as game internal versions or ROM version cutoffs), render a named `<Select>` dropdown instead of a raw numeric input, with a `Custom...` fallback item if arbitrary values may be needed.
- **Scrollable Select menus**: Keep `SelectContent` (`@/components/composed/select`) single-scroll (`overflow-hidden flex flex-col`, scrolling only on its inner listbox viewport with pointer-event guards during wheel scrolling) so long lists never bounce or jump highlight while scrolling.
- **Interactive item separation**: Never let hovered, focused, or active pill highlights touch adjacent items above or below. Maintain explicit gaps between interactive siblings across all navigation lists and menus (`gap-1.5` on `SidebarMenu`, `gap-1` on `SidebarMenuSub`, `SelectContent`/`SelectGroup`, `DropdownMenu*`, `CommandGroup`, and `TabsList`).
