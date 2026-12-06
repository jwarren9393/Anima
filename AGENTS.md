# Anima PWA — Agent Living Document

> **Mandatory for every agent session:** Read this file fully at the start.
> Update it before you finish any meaningful phase of work.
> Three **living documents** must stay current: **`AGENTS.md`** (always), **`PROJECT_REFERENCE.md`** (mechanics/architecture), **`README.md`** (user-visible).
> Keep language clear enough that a coding beginner (the project owner) can follow it.
>
> **Full encyclopedia:** [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md)  
> **User guide:** [`README.md`](README.md)  
> **Cloudflare:** [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md)
>
> This repo is **standalone**. Do **not** edit the Flutter Anima living docs from here.

---

## What this is

**Anima PWA** is an offline-first Progressive Web App port of **Anima** (private AI character chat).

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

**Phase:** **1.0.0** — Creation Center export/Play + card AI tools + CC polish shipped.

**Last updated:** 2026-12-06  
**Last agent action:** Shipped **1.0.0**: #1 CC export/Play, #2 Compact/Expand/Base-on/Consistency, **#2b** CC polish (gap-audit/Fill gaps, Update cast, Create/Update persona, Start roleplay pick-cast, chat-kit). Tests **115**.

### What works today

- Library chat / characters / personas / lore / Creation Center / settings
- Local `.anima-backup` create/restore (no API key)
- **Cloud sync** — Worker URL + token + optional passphrase; auto-sync when enabled
- Theme Studio Appearance; Data folder explainer; AI builders / wands / avatars (avatars local-only)
- **Creation Center** — Create/Update lorebook (gap-audit + Fill gaps on first create); Create AI characters; Update workshop cast; Create/Update my persona; Start roleplay (pick cast); Play this world; Default chat kit
- **Card AI tools** — Character ⋮ Consistency / Compact / Expand / Base on; Persona ⋮ Compact / Expand / Base on

### What does NOT work yet

- PNG SillyTavern card import UI (**queued — #3**)
- Chat copies / deeper Manage cast polish (**queued — #4**)
- Storybook chat backgrounds / Generate avatar polish (**queued — #5**)
- Cloud sync of avatars / backgrounds (intentionally skipped)

---

## Ordered product plan (build 83 gaps)

| # | Gap | Outcome |
|---|-----|---------|
| **1** | Creation Center export + Play | **Done.** |
| **2** | Compact / Expand / Base-on / Consistency | **Done.** |
| **2b** | Creation Center polish | **Done.** Gap-audit/Fill gaps; Update cast; Create/Update persona; Start roleplay; chat-kit. |
| **3** | PNG card import | SillyTavern PNG character import (JSON import already works). **← next** |
| **4** | Chat copies + Manage cast polish | Duplicate chats; richer cast UX vs Flutter. |
| **5** | Storybook / avatar polish | Deeper chat backgrounds; avatar UX polish. |

**Out of scope unless asked:** Living World, image cloud sync, inventing new prompt rules.

**Behavior contract:** Flutter Anima build 83 (`C:\Users\Jay\Git and Cursor\Git Repos\Anima`).

---

## Code map (high level)

```
src/
  db/           Dexie schema + change hooks for auto-sync
  sync/         Cloud sync (config, transport, merge, envelope, engine)
  screens/      WorkshopChatScreen + export/polish UI sheets
  services/     worldWorkshopBuilder, workshopHubService, aiFieldChanges, …
  components/   AiFieldChangesSheet, CrossReferenceSourceSheet, …
worker/
  sync-worker.js + wrangler.toml   → anima-sync
wrangler.toml                      → anima (static dist/)
docs/cloudflare-setup.md
```

---

## Next actions

1. **#3 next:** PNG SillyTavern card import.
2. Then **#4–#5** as listed above.
3. Continue product work in **this** folder only (Flutter Anima is separate).
