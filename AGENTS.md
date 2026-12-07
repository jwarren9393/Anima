# Anima PWA — Agent Living Document

> **Mandatory for every agent session:** Read this file fully at the start.
> Update it before you finish any meaningful phase of work.
> Three **living documents** must stay current: **`AGENTS.md`** (always), **`PROJECT_REFERENCE.md`** (mechanics/architecture), **`README.md`** (user-visible).
> Keep language clear enough that a coding beginner (the project owner) can follow it.
>
> **Full encyclopedia:** [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md)  
> **Front-facing README:** [`README.md`](README.md) (product name for visitors: **Anima**)  
> **Cloudflare:** [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md)
>
> This repo is **standalone** and is the active Anima product. Do **not** edit legacy Flutter living docs from here.

---

## What this is

**Anima** (this repo) is an offline-first Progressive Web App for private AI character chat.

| Item | Value |
|------|--------|
| Product behavior source | Flutter Anima build **83** |
| Stack | React / Vite / Tailwind / Dexie / vite-plugin-pwa / Vitest |
| AI backend | [NanoGPT API](https://docs.nano-gpt.com/) |
| Persistence | Dexie → IndexedDB (`anima_pwa`) |
| Hosting | Cloudflare Worker `anima` (static assets) |
| Sync | Optional Worker `anima-sync` + R2 (no API key, no images) |
| Repo | Public: https://github.com/jwarren9393/Anima-PWA |
| Folder | `C:\Users\Jay\Git and Cursor\Git Repos\Anima-PWA` |

Base chat URL: `https://nano-gpt.com/api/v1/chat/completions`  
Auth: `Authorization: Bearer <API_KEY>`

### Product direction

SillyTavern-inspired RP on phone/browser — not full ST parity. No Living World.

---

## Strict project rules

1. **React + TypeScript + Vite + Tailwind + Dexie** — keep it simple.
2. API keys in IndexedDB via `ApiKeyService` — never in source, backups, sync snapshots, or git.
3. Cloud sync never includes API key, sync credentials, avatars, or chat backgrounds.
4. After meaningful work, update living docs in **this** repo.
5. Prefer build-83 behavior; do not invent new prompt rules.
6. Deploy app Worker with `npm run deploy`; sync Worker with `npm run deploy:sync`.

---

## Current status

**Phase:** **1.4.0** — Manual Pull / Push cloud sync + full mirror.

**Last updated:** 2026-12-07  
**Last agent action:** Shipped **1.4.0** — cloud sync is now manual Pull / Push (no auto-sync); syncs everything (documents, settings, Archive) except API key, sync creds, avatars, chat backgrounds, and font size (textScale). Tests **151**.

### What works today

- Library chat / characters / personas / lore / Creation Center / settings
- Local `.anima-backup` create/restore (no API key; includes Archive)
- **Archive** — soft-delete recycle bin (restore / delete forever / empty); Settings → Archive
- **Cloud sync** — manual Pull / Push to your Cloudflare Worker + R2; syncs everything except API key, images, and font size
- Theme Studio Appearance (live chat-accurate bubble preview + RP *action* / "dialogue" colors; text scale, glass/solid, background mode, corner radius, avatar shape/size); Data folder explainer; AI builders / wands / avatars (avatars local-only)
- **Settings returnTo** — Chat / Creation Center ⋮ → Settings (or any hub tile) Back returns to that chat/workshop
- **Auto-grow textareas** — chat/CC composers and shared `TextArea` / sheets expand while typing (cap then scroll)
- **Smart punctuation on send** — `--` → — and `...` → … (plus optional auto-wrap dialogue quotes)
- **Creation Center** — lorebook (+ gap-audit/Fill gaps), AI characters, Update cast, Create/Update persona, Start roleplay, Play this world, chat kit; tap messages to edit/delete; Narrator/Director (and Option dumps) render as separate **Copy** blocks
- **Card AI tools** — Consistency / Compact / Expand / Base on (characters + personas as in Flutter)
- **PNG + JSON character import** — Settings → Characters → Import (`.json` / `.png`; PNG becomes avatar)
- **Manage cast** — reorder, library add, temporary NPC, lore + authors note + chat title + auto-reply; solo↔group bucket move
- **Avatar generate/history** — image model catalog, paid-model confirm, subscription gate, preferred square resolution, download/export from history; tap fullscreen / long-press opens card
- **Field wands** — tap opens Quick expand / More detail / Deep fill + custom guidance (lore, character, persona)
- **Sticky headers** — back/title/menu bars stay visible while scrolling
- **API catalog** — category/context/provider/browse filters remembered; All providers under a category; browse **Show more** on descriptions + **Copy** model id

### What does NOT work yet / skipped

- Chat copies — **skipped** (owner does not use)
- Storybook chat backgrounds — **skipped** (owner)
- Cloud sync of avatars / backgrounds (intentionally skipped — images stay device-local)
- Archive auto-expiry; lore-entry / category / avatar-only soft-delete (v1 skipped)

---

## Ordered product plan (build 83 gaps)

| # | Gap | Outcome |
|---|-----|---------|
| **1** | Creation Center export + Play | **Done** (1.0.0) |
| **2** | Compact / Expand / Base-on / Consistency | **Done** (1.0.0) |
| **2b** | Creation Center polish | **Done** (1.0.0) |
| **3** | PNG card import | **Done** (1.1.0) |
| **4** | Manage cast polish / chat copies | **Cast done** (1.2.0); copies **skipped** |
| **5** | Avatar polish / storybook | **Avatar done** (1.2.0); storybook **skipped** |

**Out of scope unless asked:** Living World, image cloud sync, inventing new prompt rules.

**Behavior contract:** Flutter Anima build 83 (`C:\Users\Jay\Git and Cursor\Git Repos\Anima`).

---

## Code map (high level)

```
src/
  db/           Dexie schema + trash table + change hooks for auto-sync
  sync/         Cloud sync (manual pull/push; includes trash; excludes images + font size)
  screens/      Workshop + library editors + ArchiveScreen
  services/     archiveService, worldWorkshopBuilder, characterCardCodec, …
  components/   ManageCastSheet, StickyPageHeader, AutoGrowTextarea, WorkshopMessageBody, …
worker/         anima-sync
wrangler.toml   anima (static dist/)
docs/cloudflare-setup.md
```

---

## Next actions

1. Continue owner quirk pass if more UI/behavior fixes turn up (Archive is live).
2. Continue product work in **this** folder only (Flutter Anima is separate).
