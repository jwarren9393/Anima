# Anima — Project Reference

> **Purpose:** Encyclopedia for this standalone Anima PWA repo (the primary product).
> Legacy Flutter sources are archived locally as `Legacy-Anima` — **one-way** `.anima-backup` / `memorySummary` import only (no Flutter round-trip).
> Day-to-day agent status: [AGENTS.md](AGENTS.md). User guide: [README.md](README.md). Cloudflare: [docs/cloudflare-setup.md](docs/cloudflare-setup.md).
> **Living Memory / RP engine (canonical):** [docs/memory-system.md](docs/memory-system.md).

**Last updated:** 2026-12-10 · **Version:** 1.5.6 · **Tests:** 289 · **Legacy import:** `anima_backup_v1` one-way · **Repo:** jwarren9393/Anima · **Active eng:** Living Memory UI & Settings UX overhaul + 1.5.6 polish

---

## Table of contents

1. [What Anima is](#1-what-anima-is)
2. [Legacy Flutter archive & backup import](#2-legacy-flutter-archive--backup-import)
3. [Technology stack](#3-technology-stack)
4. [Security and secrets](#4-security-and-secrets)
5. [Repository layout](#5-repository-layout)
6. [Application bootstrap](#6-application-bootstrap)
7. [Data models](#7-data-models)
8. [Persistence (IndexedDB)](#8-persistence-indexeddb)
9. [NanoGPT backend integration](#9-nanogpt-backend-integration)
10. [CORS and the Vite proxy](#10-cors-and-the-vite-proxy)
11. [Backup and restore](#11-backup-and-restore)
11b. [Cloud sync](#11b-cloud-sync)
12. [UI map](#12-ui-map-phase-1)
13. [Prompt assembly (Phase 2+)](#13-prompt-assembly-phase-2)
14. [Testing](#14-testing)
15. [Build, launch, deploy](#15-build-and-launch)
16. [Known limits](#16-known-limits)
17. [Related documents](#17-related-documents)
18. [Living Memory overhaul](#18-living-memory-overhaul)

---

## 1. What Anima is

Private, personal AI character roleplay chat delivered as an **offline-first Progressive Web App**:

- Library (chats, cards, lore, settings, images) in **IndexedDB**
- Installable via browser (manifest + service worker)
- Talks to **NanoGPT** over HTTPS with the user’s key (no Anima application server)
- Optional **cloud sync** via the owner’s Cloudflare Worker + R2

---

## 2. Legacy Flutter archive & backup import

```
Legacy Flutter (archived)              Anima (this repo — jwarren9393/Anima)
──────────────────────────             ────────────────────────────────────────
Local: ..\Legacy-Anima                 src/services/*.ts, Dexie, Vite PWA
+ Legacy-Anima.zip                     IndexedDB documents + blobs
.anima-backup (anima_backup_v1)  ──►   one-way import + memorySummary migration
                                       (no export back to Flutter)
```

- **Anima (this PWA) is the sole primary product.** Keep **one-way** restore of legacy / pre-overhaul `anima_backup_v1` backups and non-destructive `memorySummary` migration.
- Two-way round-trip compatibility with the archived Flutter app is **explicitly dropped**.
- **Never port Living World.**
- Living Memory v2 (`memoryV2`) is native to this app; see [docs/memory-system.md](docs/memory-system.md).

---

## 3. Technology stack

| Layer | Choice |
|-------|--------|
| UI | React 19 + TypeScript |
| Bundler | Vite 8 |
| CSS | Tailwind CSS 4 (@tailwindcss/vite) |
| Routing | 
eact-router-dom 7 |
| Offline shell | ite-plugin-pwa (Workbox) |
| Storage | Dexie 4 → IndexedDB DB name anima_pwa |
| Hosting | Cloudflare Worker anima (static assets) |
| Sync | Cloudflare Worker anima-sync + R2 bucket anima-sync |
| Tests | Vitest 5 |
| Icons | public/icons/anima-icon.png |
| Default look | Hearthbound (src/models/uiStyle.ts; Obsidian Gold still a preset) |

---

## 4. Security and secrets

| Rule | Detail |
|------|--------|
| API key | IndexedDB kv row `nanogpt_api_key` only |
| Backup | Never includes / restores `nanogpt_api_key` (does include Archive trash) |
| Cloud sync | Never includes API key, sync token/passphrase, avatars, chat backgrounds, or font size (textScale). Archive IS synced. |
| Sync credentials | IndexedDB `kv` `cloud_sync_config` only (device-local) |
| Git | Never commit keys; `node_modules` / `dist` / `.wrangler` gitignored |

---

## 5. Repository layout

```
/
  AGENTS.md / PROJECT_REFERENCE.md / README.md
  wrangler.toml           → anima (serves dist/)
  worker/                 → anima-sync Worker + wrangler.toml
  docs/cloudflare-setup.md
  docs/memory-system.md   Living Memory & RP engine engineering spec
  vite.config.ts
  src/
    db/                   Dexie schema + local-change hooks
    sync/                 Cloud sync client (manual pull/push overwrite, envelope, engine)
    services/             API key, settings, NanoGPT, backup, archive, …
    screens/              Including CloudSyncScreen
    components/           SharedModalSheet, Layout, AutoSyncRoot, …
    utils/                modalLayer (body lock + Escape stack), …
```

---

## 6. Application bootstrap

`src/main.tsx` → `AutoSyncRoot` → `App.tsx` (`BrowserRouter`) → `Layout` + routes:

| Path | Screen |
|------|--------|
| `/` | Home |
| `/settings/api` | API & connection |
| `/settings/backup` | Backup / restore (local file) |
| `/settings/cloud-sync` | Cloud sync (optional Worker + R2) |

No data-folder picker — the browser profile *is* the library (IndexedDB).

---

## 7. Data models

Library JSON is stored **as opaque document strings** in IndexedDB so `.anima-backup` import/export stays format-compatible (`anima_backup_v1`) without requiring a full typed rewrite of every field.

Parsed domain models (TypeScript) cover:

| Model | Meaning |
|-------|---------|
| `ChatMessage` / `ChatSession` | Bubbles, swipes, group, `castJoinedAt`, memory v2 / legacy summary, lorebookIds, moods, overrides |
| `Character` | ST-compatible card + embedded book |
| `Persona` | Structured `{{user}}` |
| `Lorebook` / `GlobalLorebook` | World Info |
| `WorldWorkshop` | Creation Center (no Living World) |

---

## 8. Persistence (IndexedDB)

**Database:** `anima_pwa` (Dexie **v2**)

| Table | Key | Contents |
|-------|-----|----------|
| `kv` | `key` | API key + preference strings (stable key names) |
| `documents` | `name` | Whitelist files (raw UTF-8 text) |
| `blobs` | `id` (`kind:fileName`) | Avatars + chat backgrounds |
| `trash` | `id` (+ `kind`, `deletedAt`) | Soft-deleted Archive items (local only) |

**Document whitelist** (`DOCUMENT_FILE_NAMES` — kept for backup/sync + one-way legacy import):

- `anima_characters.json`
- `anima_chats.json`
- `anima_personas.json`
- `anima_character_categories.json`
- `anima_lorebooks.json`
- `anima_world_workshops.json`
- `anima_composer_drafts.json`
- `anima_roadway_cache.json`
- `anima_settings.json`
- `anima_active_persona_id.txt`

**Backup preference keys:** see `src/db/schema.ts` → `BACKUP_PREFERENCE_KEYS`. Living World keys are accepted then ignored (`LEGACY_IGNORED_PREFERENCE_KEYS`).

---

## 9. NanoGPT backend integration

**Service:** `src/services/nanogptService.ts`

| Operation | Behavior |
|-----------|----------|
| `streamCompletion` / `streamToString` | SSE; `cancelActiveStream()` → `NanoGptCancelledException`; caller keeps partial text |
| `complete` | Non-stream one-shot |
| `listModels` | `GET …/models?detailed=true` |
| `fetchModelRuntimeStats` | `GET /api/models/:id/providers` |
| `listImageModels` / `generateImage` | Image catalog + generation |
| `fetchCreditUsage` | Balance + subscription usage |

**Settings:** `settingsService.getChatBaseUrl()` chooses pay-as-you-go vs subscription, and direct vs `/nano-gpt` proxy.

**Sampling:** `SamplingSettings` → `temperature`, `top_p`, optional `max_tokens`, penalties.

---

## 10. CORS and the Vite proxy

**Probe (2026-11-27):** `OPTIONS https://nano-gpt.com/api/v1/models` with browser Origin returns:

- `Access-Control-Allow-Origin: *`
- `Access-Control-Allow-Headers: Authorization`
- `Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS`

**Default:** direct `https://nano-gpt.com/api/v1` (and subscription sibling).  
**Fallback:** Vite `server.proxy` / `preview.proxy` maps `/nano-gpt` → `https://nano-gpt.com`; toggle on API screen (`nanogpt_use_dev_proxy`).

Library data works offline; chat/completions still need network to NanoGPT.

---

## 11. Backup and restore

**Format:** `anima_backup_v1` (Anima’s portable backup; also accepts legacy Flutter-era files of the same format)

```json
{
  "format": "anima_backup_v1",
  "createdAt": "…",
  "files": { "anima_chats.json": "…", … },
  "avatars": { "id.png": "<base64>" },
  "chatBackgrounds": { … },
  "settings": { "nanogpt_model": "…", … },
  "trash": [ { "id": "…", "kind": "character", "deletedAt": 0, "title": "…", "payload": "…" } ]
}
```

- Create → download `.anima-backup` from IndexedDB (includes Archive `trash` when non-empty)  
- Restore → inspect → confirm → replace documents/blobs/settings/trash; **API key untouched**  
- Implementation: `src/services/backupService.ts` + `src/services/archiveService.ts`

### Archive (soft-delete)

| Piece | Detail |
|-------|--------|
| Service | `archiveService` — archive / list / restore / purge / empty / stats |
| Kinds (v1) | `chat`, `message`, `character`, `persona`, `lorebook`, `workshop` |
| UI | Settings → Archive — category chips, Restore, Delete forever, Empty |
| Restore | Id collision → new id; library cards get “(restored)” name; messages need a live parent chat |
| Sync | **Excluded** from cloud snapshots (same spirit as avatars) |

---


## 11b. Cloud sync

Ledger-style optional sync (off by default):

| Piece | Detail |
|-------|--------|
| Format | anima_sync_v1 — document files + settings + trash (Archive) |
| Transport | GET/PUT /sync + GET /ping on Worker anima-sync, Bearer SYNC_TOKEN, ETag concurrency |
| Encryption | Optional AES-256-GCM passphrase envelope (anima-sync-encrypted) |
| Mode | **Manual only** — Pull overwrites local; Push overwrites cloud. No auto-sync. |
| UI | Settings → Cloud sync (Pull from cloud / Push to cloud) |
| Excludes | API key, sync credentials, avatars, chat backgrounds, font size (textScale) |
| Limits | 10 MB max object |

See [docs/cloudflare-setup.md](docs/cloudflare-setup.md).

## 12. UI map (Phase 3–4)

| Path | Screen |
|------|--------|
| `/` | Home — Creation Center row, chat history, gold New FAB |
| `/new/solo` | Solo setup — persona bar, Lore chip, character pick |
| `/new/group` | Group setup — Lore / Note / Auto chips, cast order |
| `/chat/:chatId` | Full chat (steering UX) |
| `/settings` | Settings hub (no Living Worlds) |
| `/settings/api` | API & connection |
| `/settings/backup` | Backup / restore |
| `/settings/cloud-sync` | Cloud sync |
| `/settings/personas` · `/settings/personas/:id` | Persona list + editor |
| `/settings/characters` · `/settings/characters/:id` | Character list + card editor |
| `/settings/lore` | World Info hub (scan depth / budget / recursive) |
| `/settings/lore/books` · `/settings/lore/:id` | Global lorebooks list + entry editor (wands) |
| `/settings/creation-center` · `…/:workshopId` | Workshop list + brainstorm (tap to edit, long-press options, `< 1/N >` swipes, Fix last → new swipe + diff review) |
| `/settings/creation-center/ai` | Creation Center AI profile (model, sampling, reply length, context, inject summary; normal scrollable page outside workshop full-bleed lock) |
| `/settings/sampling` | Generation parameters (presets, context; Memory engine link) |
| `/settings/memory` | Living Memory engine (Memory model, one-tap Memory Profile presets, plain-English Story behavior, collapsible Advanced tuning) |
| `/settings/global-prompts` | Global system + post-history prompts |
| `/settings/collaborator` | AI collaborator notes + Enter-to-send + auto-wrap |
| `/settings/character-builds` | Character & persona build model / sampling / prompts |
| `/settings/appearance` | Theme Studio (default Hearthbound; border + fonts/radius on presets; slim scrollbars; colors / fonts → `ui_style_json`) |
| `/settings/archive` | Soft-delete Archive (restore / purge / empty) |
| `/settings/data-folder` | IndexedDB explainer → Backup |

Chat chrome: voice row above composer; You long-press → Impersonate / My line…; cast long-press → Guide AI (returns to You); slim message menu (Paths last); Narrator/Director centered cards; Group react; swipes; Rewrite; Paths + direction; scene moods; RP rich text (`onGold` for user bubbles).

**Sheets / modals (1.5.1):** Almost all popups use `SharedModalSheet` (portal to `document.body`, ref-counted `modalLayer` body scroll lock + `#root` inert, `visualViewport` positioning, `overscroll-behavior: contain`). Chat + workshop **Edit Message** use `StaticModalTextarea` (flex fill + internal scroll — no AutoGrow). Composers keep softened `AutoGrowTextarea`. Viewport meta includes `interactive-widget=resizes-content`. Avatar fullscreen stays its own overlay.

Library editors: CRUD + JSON import (characters / personas / lore); ~token badges; workshop streaming uses `creationCenterAi.buildWorkshopStreamContext` → CC AI profile + `workshopCollaboratorSystemPrompt` (+ optional World Summary inject / reply-length guidance / per-workshop `workshopGuidanceNote`) + `NanoGptService.streamCompletion`. Workshop messages support single-tap editing, long-press options (Edit, Copy, Regenerate, Swipe/New swipe, Rewind, Delete), inline `< 1/N >` swipes on assistant replies, and **Fix last** (saves as a new swipe with a collapsed-diff Keep/Revert review via `textDiff`). Workshop replies parse fenced / labeled Narrator·Director cards (and Option dumps) into `WorkshopMessageBody` copy blocks. Browse models: expandable descriptions + Copy model id.

---

## 13. Prompt assembly (Phase 3)

`ChatTurnService.buildApiMessages` follows [docs/memory-system.md](docs/memory-system.md) §14:

1. **System** — `PromptBuilder.buildSystemPrompt` (frames static Character card, Persona, Scenario, and World Info as Baseline / Origin Reference when Living Memory is active) + `LIVING_MEMORY_PRECEDENCE` whenever `memoryV2` is active (master library cards/lorebooks are never mutated across campaigns)
2. **Living Memory** — `memoryPromptService` (Current Evolving Canon: Now + speaker-scoped Canon/Episodes); legacy Scene/Ledger/`[pin]` only if `memoryV2` absent
3. **Catch-up / joiner** — `buildJoinerOnboardingBlock` / join notice when `castJoinedAt` &gt; 0; raw `buildCatchUpBlock` legacy-only
4. **History** — `selectHistory` by `coveredThroughMessageId` (or legacy index) + presence filter / `filterHistoryForSpeakers` for group beats (narrator/director omitted; late law instead)
5. **Nudges** — continue / impersonate / greeting
6. **Post-history** — includes `AuthorsNoteComposer.effectiveNote` (moods + manual + vocabulary law)
7. **Late law** — `NarratorService.activeSceneLawBlock` (solo or **group** with movement deltas / backdrop) + Director + PLAYER GUIDE

Supporting: `LorebookService` (+ optional public memory haystack), `RoadwayService` (**Paths brainstorming only — not memory**), `GroupReplyService`, `ReplyRewriteService`, `autoWrapDialogue`, `speakerPrefix`, `ExplicitSceneGuidance`, `observableRpTextForOthers`.

**Authority:** Live Messages & Active Scene Law &gt; Current Evolving Canon (Living Memory) &gt; Baseline / Origin Reference (Static Cards, Personas &amp; Lorebook).

---

## 14. Testing

```powershell
npm test          # Vitest — 281 tests
npm run build     # tsc -b && vite build (+ SW)
```

Key suites: Phase 1 backup + `archiveService.test.ts` + Phase 2 engines + `memory.foldResilience.test.ts` + `engine.phase3.test.ts` + `library.phase4.test.ts` + `memory.phase1.test.ts` … `memory.phase6.test.ts` (X-Ray / RP style / workshop seed) + `memory.uiOverhaul.test.ts` (Card search/sort/delete/undo/state persistence + Memory Profile presets + CC scroll/worldbuilder + baseline vs evolving canon framing).

---

## 15. Build, launch, deploy

```powershell
cd Anima
npm install
npm run dev       # http://localhost:5173
npm run preview   # production build preview (+ proxy)
```

---

## 16. Known limits

Planned gaps (see `AGENTS.md`): **#1–#2b** in **1.0.0**; **#3** PNG in **1.1.0**; **#4/#5** Manage cast + avatar polish in **1.2.0** (chat copies + storybook still skipped); **1.2.1–1.2.6** owner quirk passes; **1.3.0** Delete Archive (recycle bin); **1.4.0** manual Pull/Push cloud sync (full mirror minus images + font size); **1.5.0** Living Memory Phases 0–6; **1.5.1** shared mobile sheet/modal contract; **1.5.2** Living Memory fold resilience + clearer Retry UX; **1.5.3** dedicated Creation Center AI settings; **1.5.4** Living Memory Card & Memory Settings UX overhaul; **1.5.5** Memory Card safe delete/undo, Creation Center AI mobile scroll & worldbuilder steer, and Baseline vs Evolving Canon framing; **1.5.6** Creation Center long-press message options, swipes, Fix last diff review, non-autofocus Edit Message sheet, Home-only PWA update-ready restart banner (`vite-plugin-pwa` `prompt` mode + `pwaUpdateService`), `StaticModalTextarea` for World Summary/Guidance sheets, persistent composer drafts (`composerDraft`), sticky-header Settings save confirmation, expanded Chat/Creation Center Context Estimates + workshop token total, `returnStack` Back navigation (`settingsNav`), and auto-update World Summary on overflow (`maybeAutoUpdateWorkshopSummary`). Service worker precaches shell; NanoGPT calls are network-dependent.

### Manage cast (`ChatService.updateSessionCast`)

- Reorders / adds / removes participants; records `castJoinedAt` for newcomers.
- Solo (1 member) ↔ group (2+) moves the chat between the character bucket and `__groups__`.
- Chat ⋮ → Manage cast also edits lorebook ids, authors note, chat title, and auto-reply; Group setup and Manage cast can add temporary NPCs (`Character.temporary`).

### Avatar generate / history

- `GenerateAvatarSheet` loads NanoGPT image catalog, confirms paid models, enforces subscription-only catalog when that setting is on, saves chosen model, sends preferred square `resolution`.
- `AvatarHistorySheet` supports use / download export / delete (⋮ + long-press).
- `avatarPromptBuilder` extracts appearance-focused lines (~1150 char ceiling).

---

## 17. Related documents

| File | Purpose |
|------|---------|
| [`AGENTS.md`](AGENTS.md) | Agent status / roadmap |
| [`README.md`](README.md) | User guide |
| [`docs/memory-system.md`](docs/memory-system.md) | **Canonical** Living Memory & RP engine engineering spec |
| [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md) | Hosting + sync Worker setup |
| Local `..\Legacy-Anima` (+ zip outside Git Repos) | Archived Flutter sources — historical reference only; do not edit from this repo |

---

## 18. Living Memory overhaul

| Item | Detail |
|------|--------|
| Spec | [`docs/memory-system.md`](docs/memory-system.md) |
| Phase 0 | **Done** — audit, Roadway decoupled, full contracts + edge polish (`entityLabels`/B14, Episode visibility, superseded exclusion, X-Ray ring ≤25 in RAM only) |
| Phase 1 | **Done** — `src/models/memoryV2.ts`, `memoryCursor`, `memoryMigrationService`; additive `ChatSession.memoryV2`; Paths deep-clone + cursor repair; heuristic Scene/Ledger → seed; backup/sync keys |
| Phase 2 | **Done** — `memoryExtractService`, `memoryCurateService`, `memoryFoldService`, `memorySchedulerService`; ChatScreen silent wiring; Narrator-jump boundary; supersede linkage; NPC auto-register; transient `'running'` RAM-only. **1.5.2 resilience:** `normalizeRawPatchOpShape` + Pass 1/2 silent repair retry; `memoryFoldErrorCopy`; lastRun `detail`; manual Retry feedback |
| Phase 3 | **Done** — `memoryPromptService`; §14 `ChatTurnService` wiring; joiner onboarding (B5/B6); group-react presence + history union / memory intersection (B7); lore precedence + public haystack (B8); Roadway no-op disposition |
| Phase 4 | **Done** — `MemorySettingsScreen` `/settings/memory`; Sampling cleanup; quiet sync divider + live fold pulse + error retry; preset/model non-clobber; resilient divider resolve. **UX overhaul:** Memory model + one-tap Memory Profiles (`Light & Fast`, `Balanced Story`, `Deep Chronicle`) + plain-English Story behavior up front; timing/budgets/sampling/custom instructions tucked into a collapsible Advanced drawer |
| Phase 5 | **Done** — `MemoryCardSheet` + `memoryCardService` + `memoryCardUiState`; tabbed `Now` / `Threads` / `Facts & Secrets` / `Episodes` with live badge counts, sticky search + filters (`Active only`, `Show faded & resolved`, `Secrets only`, `By character`), explicit sorting, labeled priority selectors (`5 · Core` … `1 · Trivial`), safe two-step delete + instant Undo for facts/threads/episodes (cursor-safe), per-chat scroll/view persistence + Back to top; Summarize·Undo·Re-run·Migrate; knownBy / fold-race / legacy-banner locks (§17) |
| Phase 6 | **Done** — `promptXrayService` (RAM ring ≤25) + Inspect prompt; `rpStyleService` + chat overrides; Workshop Canon seed; §19.4 locks |
| Replace | Scene / Ledger / `[pin]` markdown memory (prompt path uses `memoryV2` when present; legacy fallback retained) |
| Legacy import | One-way `.anima-backup` / `memorySummary` import + migration; no Flutter round-trip after `memoryV2` |
| Roadway | Paths player-option brainstorming only; not part of memory pipeline |
