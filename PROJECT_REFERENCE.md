# Anima PWA — Project Reference

> **Purpose:** Encyclopedia for the **PWA port** on branch `pwa-migration`.  
> Flutter product encyclopedia remains at repo-root [`../PROJECT_REFERENCE.md`](../PROJECT_REFERENCE.md) (build 83) — use it as the behavior contract when porting.  
> Day-to-day agent status: [`AGENTS.md`](AGENTS.md). User guide: [`README.md`](README.md).

**Last updated:** 2026-11-28 · **PWA version:** 0.5.0-gaps · **Tests:** 93 · **Target parity:** Flutter build **83** · **Branch:** `pwa-migration`

---

## Table of contents

1. [What Anima PWA is](#1-what-anima-pwa-is)
2. [Relationship to Flutter Anima](#2-relationship-to-flutter-anima)
3. [Technology stack](#3-technology-stack)
4. [Security and secrets](#4-security-and-secrets)
5. [Repository layout (`web_pwa/`)](#5-repository-layout-web_pwa)
6. [Application bootstrap](#6-application-bootstrap)
7. [Data models (target parity)](#7-data-models-target-parity)
8. [Persistence (IndexedDB)](#8-persistence-indexeddb)
9. [NanoGPT backend integration](#9-nanogpt-backend-integration)
10. [CORS and the Vite proxy](#10-cors-and-the-vite-proxy)
11. [Backup and restore](#11-backup-and-restore)
12. [UI map (Phase 1)](#12-ui-map-phase-1)
13. [Prompt assembly (Phase 2+)](#13-prompt-assembly-phase-2)
14. [Testing](#14-testing)
15. [Build and launch](#15-build-and-launch)
16. [Known limits](#16-known-limits)
17. [Related documents](#17-related-documents)

---

## 1. What Anima PWA is

Private, personal AI character roleplay chat — same product as Flutter Anima — delivered as an **offline-first PWA**:

- Library (chats, cards, lore, settings, images) in **IndexedDB**
- Installable via browser (manifest + service worker)
- Talks to **NanoGPT** over HTTPS with the user’s key (no Anima backend)

---

## 2. Relationship to Flutter Anima

```
Flutter main (build 83)          pwa-migration / web_pwa/
─────────────────────            ─────────────────────────
lib/services/*.dart       ──►    src/services/*.ts  (ports)
lib/models/*.dart         ──►    src/types + future models
Documents/Anima JSON      ──►    Dexie documents + blobs
.anima-backup             ◄──►   identical anima_backup_v1
Root AGENTS.md            ║      web_pwa/AGENTS.md (separate)
```

- **Behavior contract:** root `PROJECT_REFERENCE.md` §§7–25 (build 83).
- **Never port Living World** (removed on main).
- Root Flutter living docs are **not** updated on this branch.

---

## 3. Technology stack

| Layer | Choice |
|-------|--------|
| UI | React 19 + TypeScript |
| Bundler | Vite 8 |
| CSS | Tailwind CSS 4 (`@tailwindcss/vite`) |
| Routing | `react-router-dom` 7 |
| Offline shell | `vite-plugin-pwa` (Workbox) |
| Storage | Dexie 4 → IndexedDB DB name `anima_pwa` |
| Tests | Vitest 5 |
| Icons | `public/icons/anima-icon.png` (from `assets/branding/anima_icon.png`) |
| Default look | Obsidian Gold (`src/theme/colors.ts`) |

---

## 4. Security and secrets

| Rule | Detail |
|------|--------|
| API key | IndexedDB `kv` row `nanogpt_api_key` only |
| Backup | Never includes / restores `nanogpt_api_key` |
| Git | Never commit keys; `web_pwa/node_modules` and `dist` gitignored |

---

## 5. Repository layout (`web_pwa/`)

```
web_pwa/
  AGENTS.md / PROJECT_REFERENCE.md / README.md
  vite.config.ts          plugins, PWA, proxy, Vitest
  src/
    db/                   Dexie schema + DB
    services/             API key, settings, NanoGPT, backup
    types/                NanoGPT catalog types
    screens/              Phase 1 screens
    components/           Layout shell
    theme/                Color tokens
```

Cursor F5 configs live in repo `.vscode/launch.json` + `tasks.json` (shared with Flutter configs).

---

## 6. Application bootstrap

`src/main.tsx` → `App.tsx` (`BrowserRouter`) → `Layout` + routes:

| Path | Screen |
|------|--------|
| `/` | Home (Phase 1 status + library counts) |
| `/settings/api` | API & connection |
| `/settings/backup` | Backup / restore |
| `/stream-test` | SSE + Stop proof |

No data-folder picker — the browser profile *is* the library (IndexedDB).

---

## 7. Data models (target parity)

Phase 1 stores Flutter JSON **as opaque document strings** so backup round-trips without a full TS model layer yet.

When Phase 2–4 parse those documents, mirror Flutter:

| Flutter | Meaning |
|---------|---------|
| `ChatMessage` / `ChatSession` | Bubbles, swipes, group, `castJoinedAt`, memory, lorebookIds, moods, overrides |
| `Character` | ST-compatible card + embedded book |
| `Persona` | Structured `{{user}}` |
| `Lorebook` / `GlobalLorebook` | World Info |
| `WorldWorkshop` | Creation Center (no Living World) |

Canonical field lists: root `PROJECT_REFERENCE.md` §7.

---

## 8. Persistence (IndexedDB)

**Database:** `anima_pwa` (Dexie v1)

| Table | Key | Contents |
|-------|-----|----------|
| `kv` | `key` | API key + preference strings (Flutter SettingsStore key names) |
| `documents` | `name` | Whitelist files (raw UTF-8 text) |
| `blobs` | `id` (`kind:fileName`) | Avatars + chat backgrounds |

**Document whitelist** (same as Flutter `AppBackupService.documentFileNames`):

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

**Backup preference keys:** see `src/db/schema.ts` → `BACKUP_PREFERENCE_KEYS` (mirrors Flutter `SettingsService.backupPreferenceKeys`). Living World keys are accepted then ignored (`LEGACY_IGNORED_PREFERENCE_KEYS`).

---

## 9. NanoGPT backend integration

**Service:** `src/services/nanogptService.ts` (port of `lib/services/nanogpt_service.dart`)

| Operation | Behavior |
|-----------|----------|
| `streamCompletion` / `streamToString` | SSE; `cancelActiveStream()` → `NanoGptCancelledException`; caller keeps partial text |
| `complete` | Non-stream one-shot |
| `listModels` | `GET …/models?detailed=true` |
| `fetchModelRuntimeStats` | `GET /api/models/:id/providers` |
| `listImageModels` / `generateImage` | Image catalog + generation |
| `fetchCreditUsage` | Balance + subscription usage |

**Settings:** `settingsService.getChatBaseUrl()` chooses pay-as-you-go vs subscription, and direct vs `/nano-gpt` proxy.

**Sampling:** `SamplingSettings` → `temperature`, `top_p`, optional `max_tokens`, penalties — same shapes as Flutter.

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

**Format:** `anima_backup_v1` (identical to Flutter build 83)

```json
{
  "format": "anima_backup_v1",
  "createdAt": "…",
  "files": { "anima_chats.json": "…", … },
  "avatars": { "id.png": "<base64>" },
  "chatBackgrounds": { … },
  "settings": { "nanogpt_model": "…", … }
}
```

- Create → download `.anima-backup` from IndexedDB  
- Restore → inspect → confirm → replace documents/blobs/settings; **API key untouched**  
- Implementation: `src/services/backupService.ts`

---

## 12. UI map (Phase 3–4)

| Path | Screen |
|------|--------|
| `/` | Home — Creation Center row, chat history, gold New FAB |
| `/new/solo` | Solo setup — persona bar, Lore chip, character pick |
| `/new/group` | Group setup — Lore / Note / Auto chips, cast order |
| `/chat/:chatId` | Full chat (build 83 steering UX) |
| `/settings` | Settings hub (no Living Worlds) |
| `/settings/api` | API & connection |
| `/settings/backup` | Backup / restore |
| `/settings/personas` · `/settings/personas/:id` | Persona list + editor |
| `/settings/characters` · `/settings/characters/:id` | Character list + card editor |
| `/settings/lore` | World Info hub (scan depth / budget / recursive) |
| `/settings/lore/books` · `/settings/lore/:id` | Global lorebooks list + entry editor (wands) |
| `/settings/creation-center` · `…/:workshopId` | Workshop list + brainstorm + Fix last |
| `/settings/sampling` | Generation parameters (presets, context, auto-summarize) |
| `/settings/global-prompts` | Global system + post-history prompts |
| `/settings/collaborator` | AI collaborator notes + Enter-to-send + auto-wrap |
| `/settings/character-builds` | Character & persona build model / sampling / prompts |
| `/settings/appearance` | Theme Studio (presets / colors / fonts → `ui_style_json`) |
| `/settings/data-folder` | IndexedDB explainer → Backup |
| `/stream-test` | SSE diagnostic |

Chat chrome: voice row above composer; You long-press → Impersonate / My line…; cast long-press → Guide AI (returns to You); slim message menu (Paths last); Narrator/Director centered cards; Group react; swipes; Rewrite; Paths + direction; scene moods; RP rich text (`onGold` for user bubbles).

Library editors: CRUD + JSON import (characters / personas / lore); ~token badges; workshop streaming uses `workshopCollaboratorSystemPrompt` + `NanoGptService.streamCompletion`.

---

## 13. Prompt assembly (Phase 2–3)

`ChatTurnService.buildApiMessages` mirrors Flutter `_buildApiMessages` order:

1. **System** — `PromptBuilder.buildSystemPrompt`
2. **Memory** — filtered via `PresenceService` + format block
3. **Catch-up** — `buildCatchUpBlock` when `castJoinedAt` &gt; 0
4. **History** — `ChatContextService.selectHistory` + presence filter (narrator/director omitted; late law instead)
5. **Nudges** — continue / impersonate / character guide
6. **Post-history** — includes `AuthorsNoteComposer.effectiveNote` (moods + manual + vocabulary law)
7. **Late law** — `NarratorService.activeSceneLawBlock` (solo or **group** with movement deltas / backdrop) + Director + PLAYER GUIDE

Supporting: `LorebookService`, memory Scene/Ledger/`[pin]`, `RoadwayService`, `GroupReplyService`, `ReplyRewriteService`, `autoWrapDialogue`, `speakerPrefix`, `ExplicitSceneGuidance`, `observableRpTextForOthers`.

---

## 14. Testing

```powershell
cd web_pwa
npm test          # Vitest — 84 tests
npm run build     # tsc -b && vite build (+ SW)
```

Key suites: Phase 1 backup + Phase 2 engines + `engine.phase3.test.ts` + `library.phase4.test.ts` (card/lore/workshop round-trips).

---

## 15. Build and launch

```powershell
cd web_pwa
npm install
npm run dev       # http://localhost:5173
npm run preview   # production build preview (+ proxy)
```

F5: **Anima PWA (Vite)** or **Anima PWA (Edge)** → task `anima-pwa-dev`.

---

## 16. Known limits

- Creation Center lore/character export + Play; Compact/Consistency menus; PNG import; deeper chat storybook backgrounds  
- CC export lorebook / create characters / Play this world not in PWA yet  
- Creation Center lore/character export + Play; Compact/Consistency menus; PNG import; deeper chat storybook backgrounds  
- Manage cast / Chat copies / categories / PNG import / Generate avatar incomplete vs Flutter  
- Service worker precaches shell; NanoGPT calls are network-dependent

---

## 17. Related documents

| File | Purpose |
|------|---------|
| [`AGENTS.md`](AGENTS.md) | PWA agent status / roadmap |
| [`README.md`](README.md) | PWA user guide |
| [`../PROJECT_REFERENCE.md`](../PROJECT_REFERENCE.md) | Flutter build 83 encyclopedia (behavior contract) |
| [`../AGENTS.md`](../AGENTS.md) | Flutter agent doc — do not edit on this branch |
