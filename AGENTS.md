# Anima — Agent Living Document

> **Mandatory for every agent session:** Read this file fully at the start.
> Update it before you finish any meaningful phase of work.
> Three **living documents** must stay current: **`AGENTS.md`** (always), **`PROJECT_REFERENCE.md`** (mechanics/architecture), **`README.md`** (user-visible).
> Keep language clear enough that a coding beginner (the project owner) can follow it.
>
> **Full encyclopedia:** [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md)  
> **Front-facing README:** [`README.md`](README.md) (product name: **Anima**)  
> **Cloudflare:** [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md)  
> **Living Memory / RP engine:** [`docs/memory-system.md`](docs/memory-system.md)
>
> This repo is the **standalone primary Anima product** (offline-first PWA). Do **not** edit archived legacy Flutter sources from here.

---

## What this is

**Anima** is an offline-first Progressive Web App for private AI character chat.

| Item | Value |
|------|--------|
| Product | Anima (standalone PWA) |
| Stack | React / Vite / Tailwind / Dexie / lucide-react / vite-plugin-pwa / Vitest |
| AI backend | [NanoGPT API](https://docs.nano-gpt.com/) |
| Persistence | Dexie → IndexedDB (`anima_pwa`) |
| Hosting | Cloudflare Worker `anima` (static assets) |
| Sync | Optional Worker `anima-sync` + R2 (no API key, no images) |
| GitHub repo | Public: https://github.com/jwarren9393/Anima |
| Workspace folder | `Anima` (this repo; active coding workstation: Antigravity) |
| Legacy Flutter archive | Local folder `..\Legacy-Anima` + zip `..\Legacy-Anima.zip` (reference only) |

Base chat URL: `https://nano-gpt.com/api/v1/chat/completions`  
Auth: `Authorization: Bearer <API_KEY>`

### Product direction

SillyTavern-inspired RP on phone/browser — not full ST parity. No Living World.

**Platform stance:** This PWA is the sole primary Anima app. Preserve **one-way** import of legacy `.anima-backup` / `anima_backup_v1` files and non-destructive `memorySummary` → Living Memory migration. Do **not** require export compatibility with the archived Flutter app.

---

## Strict project rules

1. **React + TypeScript + Vite + Tailwind + Dexie** — keep it simple.
2. API keys in IndexedDB via `ApiKeyService` — never in source, backups, sync snapshots, or git.
3. Cloud sync never includes API key, sync credentials, avatars, or chat backgrounds.
4. After meaningful work, update living docs in **this** repo.
5. Living Memory work follows [`docs/memory-system.md`](docs/memory-system.md) (full replacement of Scene/Ledger/`[pin]`).
6. Deploy app Worker with `npm run deploy`; sync Worker with `npm run deploy:sync`.
7. For multi-phase tracks: **one phase at a time**; verify with `npm test` && `npm run build`; commit & push when the owner asks.

---

## Current status

**Phase:** **Owner fixes Phases 1–3 + Living Memory UI/Settings overhaul + 1.5.6 polish complete**. App product version **1.5.6**. Living Memory eng Phases 0–6 remain complete.

**Last updated:** 2026-12-09  
**Last agent action:** Fixed Creation Center World Summary / Guidance modal cutoff (`fillHeight` + `flexBody` + `StaticModalTextarea`), added persistent composer drafts across navigation (`composerDraft`), added sticky-header `Saved` confirmations across Settings screens, added Context Estimate + live token total badge in Creation Center (plus expanded Chat Context Estimate with next-reply & total-chat tokens), and fixed nested Back navigation (`returnStack` + `replace: true` via `settingsNav`).

### Active focus

**Next:** Owner-driven product polish. Living Memory eng Phases 0–6 and owner fixes 1–3 are done — see [`docs/memory-system.md`](docs/memory-system.md).

### What works today

- Library chat / characters / personas / lore / Creation Center / settings
- **PWA updates** — `vite-plugin-pwa` in `prompt` mode (`pwaUpdateService`); new builds show a tap-to-restart banner on Home only so active chats are never interrupted
- Local `.anima-backup` create/restore (no API key; includes Archive) — also imports legacy Flutter-era backups
- **Archive** — soft-delete recycle bin (restore / delete forever / empty); Settings → Archive
- **Cloud sync** — manual Pull / Push overwrite to your Cloudflare Worker + R2; syncs everything except API key, images, and font size (no three-way merge)
- Theme Studio Appearance (default **Hearthbound**; also Mirkwood Slate / Rivendell Vellum / Obsidian Gold + legacy presets; live bubble preview + RP *action* / "dialogue"; border token; slim scrollbars; text scale, glass/solid, background mode, corner radius, avatar shape/size; presets can set fonts/radius); Data folder explainer; AI builders / wands / avatars (avatars local-only)
- **Settings returnTo** — Chat / Creation Center ⋮ → Settings (or any hub tile) Back returns cleanly up the navigation stack (`returnStack` + `replace: true`) without duplicating browser history; Home → Workshop / All worlds returns directly to Home
- **Shared modal/sheet contract** — portaled sheets lock background scroll, mark `#root` inert, track `visualViewport` so panels/actions stay above the Android soft keyboard; `overscroll-behavior: contain`
- **Edit Message (chat + workshop)** — static flex scrollable textarea (no auto-grow thrash); Save/Cancel stay pinned in the sheet footer
- **Auto-grow textareas** — composers and shared `TextArea` still grow while typing (cap then scroll); height only updates when size actually changes
- **Smart punctuation on send** — `--` → — and `...` → … (plus optional auto-wrap dialogue quotes)
- **Creation Center** — worldbuilder-first AI collaborator (architecture, factions, locations, systems, character foundations over unsolicited plot arcs); lorebook (+ gap-audit/Fill gaps), AI characters, Update cast, Create/Update persona, Start roleplay, Play this world (+ optional Living Memory Canon seed), chat kit; tap messages to edit, long-press for options (Edit, Copy, Regenerate, Swipe/New swipe, Rewind, Delete) + inline `< 1/N >` swipe bar; Narrator/Director (and Option dumps) render as separate **Copy** blocks
- **Creation Center AI (1.5.3)** — dedicated profile at `/settings/creation-center/ai` (full mobile page scroll fixed; inherit main model, sampling, Short/Normal/Long, context budget, inject World Summary); workshop ⋮ → Workshop guidance… + Generate/Update World Summary; gear from CC list / workshop
- **Card AI tools** — Consistency / Compact / Expand / Base on (characters + personas)
- **PNG + JSON character import** — Settings → Characters → Import (`.json` / `.png`; PNG becomes avatar)
- **Manage cast** — reorder, library add, temporary NPC, lore + authors note + chat title + auto-reply + per-chat RP style; solo↔group bucket move
- **Avatar generate/history** — image model catalog, paid-model confirm, subscription gate, preferred square resolution, download/export from history; tap fullscreen / long-press opens card
- **Field wands** — tap opens Quick expand / More detail / Deep fill + custom guidance (lore, character, persona)
- **Sticky headers** — back/title/menu bars stay visible while scrolling
- **API catalog** — category/context/provider/browse filters remembered; All providers under a category; browse **Show more** on descriptions + **Copy** model id
- **Living Memory v2 data layer** — `memoryV2` on chats (Canon / Episodes / Now / `entityLabels`), message-ID cursors, Paths clone, heuristic legacy migration (legacy Scene/Ledger string retained)
- **Living Memory fold engine (Phase 2)** — Pass 1 extract + Pass 2 patch ops + background scheduler; Summarize Now / cadence / Narrator jump; Undo / Re-run APIs; silent ChatScreen wiring
- **Living Memory fold resilience (1.5.2)** — normalize flattened `append_episode` / missing `presentEntityIds`; one silent model repair retry on JSON/schema fail; schema failures retryable; plain-English chat banner + raw `detail` on Memory Card; manual Retry → Retrying… / Updated / Still failed
- **Living Memory prompt injection (Phase 3)** — speaker-scoped Canon/Episodes; faded/superseded excluded; Now subordinate header; joiner onboarding; group-beat intersection + presence guard; static Character cards, Personas, Scenario, and Lorebooks explicitly framed as Baseline / Origin Reference while Living Memory is framed as Current Evolving Canon that wins on conflict (master library cards never mutated); optional public memory haystack; legacy markdown only if `memoryV2` absent
- **Living Memory settings + quiet UI (Phase 4 + UX overhaul)** — `/settings/memory` (Memory model + Browse Models at top, one-tap Memory Profile presets `Light & Fast` / `Balanced Story` / `Deep Chronicle` without clobbering the chosen model, plain-English Story behavior controls, and a collapsible Advanced engine tuning drawer for cadence/budgets/sampling/custom instructions); Sampling links only; chat sync divider by message id; live fold pulse (RAM-only); quiet fold error retry
- **Living Memory Card UI (Phase 5 + UX overhaul)** — chat Memory drawer: tabbed `Now` / `Threads` / `Facts & Secrets` / `Episodes` with live badge counts, sticky cross-tab search + quick filters (`Active only`, `Show faded & resolved`, `Secrets only`, `By character`), explicit sorting (`Newest first`, `Chronological`, `Importance`, `By character`), labeled priority selectors (`Priority: 5 · Core` … `1 · Trivial` + guide), safe two-step delete + instant Undo for facts/threads/episodes without disturbing fold cursors, per-chat `sessionStorage` view/scroll persistence + `Back to top` button; Summarize·Undo·Re-run; migrate banner + read-only legacy; no empty knownBy; fold-race lock; manual `entityLabels` upsert; expandable Last fold error
- **Prompt X-Ray + RP style (Phase 6)** — message menu Inspect prompt (last 25 turns in RAM only); consolidated post-history style; global + chat dialogue/anti-OOC controls; plain-English prompt stack on Global prompts

### What does NOT work yet / skipped

- Chat copies — **skipped** (owner does not use)
- Storybook chat backgrounds — **skipped** (owner)
- Cloud sync of avatars / backgrounds (intentionally skipped — images stay device-local)
- Archive auto-expiry; lore-entry / category / avatar-only soft-delete (v1 skipped)
- Two-way export to the archived Flutter app — **dropped** (one-way import only)

---

## Ordered product plan (historical gaps — complete)

| # | Gap | Outcome |
|---|-----|---------|
| **1** | Creation Center export + Play | **Done** (1.0.0) |
| **2** | Compact / Expand / Base-on / Consistency | **Done** (1.0.0) |
| **2b** | Creation Center polish | **Done** (1.0.0) |
| **3** | PNG card import | **Done** (1.1.0) |
| **4** | Manage cast polish / chat copies | **Cast done** (1.2.0); copies **skipped** |
| **5** | Avatar polish / storybook | **Avatar done** (1.2.0); storybook **skipped** |

**Eng track:** Living Memory & RP engine — Phases **0–6 complete** in [`docs/memory-system.md`](docs/memory-system.md).

**Out of scope unless asked:** Living World, image cloud sync, inventing new prompt rules outside the memory/RP-engine spec.

**Behavior contract:** Product behavior is defined by this repo’s living docs and code. Legacy Flutter sources are archived locally for historical reference only; memory v2 follows [`docs/memory-system.md`](docs/memory-system.md).

---

## Code map (high level)

```
src/
  db/           Dexie schema + trash table + change hooks (local-edit signals; sync itself is manual)
  sync/         Cloud sync (manual Pull/Push overwrite; includes trash; excludes images + font size)
  models/       chat (+ memoryV2 + rpStyle overrides), memorySummary (legacy), …
  screens/      Workshop + CreationCenterAiSettingsScreen + library editors + ArchiveScreen + MemorySettingsScreen
  services/     archiveService, creationCenterAi, worldWorkshopBuilder, characterCardCodec,
                chatTurnService, presenceService, chatContextService (legacy memory),
                memoryCursor (incl. sync divider resolve), memoryMigrationService,
                memoryExtractService, memoryCurateService,
                memoryFoldService (+ subscribeLiveFoldStatus), memoryFoldErrorCopy,
                memorySchedulerService,
                memoryPromptService (Phase 3 injection),
                memoryCardService (Phase 5 Card helpers + search/filter/sort),
                memoryCardUiState (per-chat tab/filter/scroll persistence),
                promptXrayService / rpStyleService / workshopMemorySeed (Phase 6),
                roadwayService (Paths brainstorming — NOT memory), …
  components/   SharedModalSheet (+ StaticModalTextarea), UiIcon, ManageCastSheet, MemoryCardSheet, StickyPageHeader, AutoGrowTextarea, WorkshopMessageBody, …
  utils/        modalLayer (ref-counted scroll lock + Escape stack), …
worker/         anima-sync
wrangler.toml   anima (static dist/)
docs/cloudflare-setup.md
docs/memory-system.md   ← Living Memory & RP engine engineering spec (canonical)
```

---

## Next actions

1. Owner fixes Phases 1–3 are **done**. Prefer further owner-driven polish next.
2. Continue product work in **this** folder only (legacy Flutter is archived as `Legacy-Anima`).
