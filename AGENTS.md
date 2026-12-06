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

**Phase:** **1.2.0** — Manage cast + avatar polish (non-skipped halves of gaps #4/#5).

**Last updated:** 2026-12-06  
**Last agent action:** Shipped **1.2.0** Manage cast + avatar polish; follow-up parity for cast title/authors note + subscription image gate. Chat copies & storybook still skipped. Tests **128**.

### What works today

- Library chat / characters / personas / lore / Creation Center / settings
- Local `.anima-backup` create/restore (no API key)
- **Cloud sync** — Worker URL + token + optional passphrase; auto-sync when enabled
- Theme Studio Appearance; Data folder explainer; AI builders / wands / avatars (avatars local-only)
- **Creation Center** — lorebook (+ gap-audit/Fill gaps), AI characters, Update cast, Create/Update persona, Start roleplay, Play this world, chat kit
- **Card AI tools** — Consistency / Compact / Expand / Base on (characters + personas as in Flutter)
- **PNG + JSON character import** — Settings → Characters → Import (`.json` / `.png`; PNG becomes avatar)
- **Manage cast** — reorder, library add, temporary NPC, lore + authors note + chat title + auto-reply; solo↔group bucket move
- **Avatar generate/history** — image model catalog, paid-model confirm, subscription gate, preferred square resolution, download/export from history

### What does NOT work yet / skipped

- Chat copies — **skipped** (owner does not use)
- Storybook chat backgrounds — **skipped** (owner)
- Cloud sync of avatars / backgrounds (intentionally skipped)
- Owner-noticed tweaks/quirks — next after this push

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
  db/           Dexie schema + change hooks for auto-sync
  sync/         Cloud sync
  screens/      Workshop + library editors
  services/     worldWorkshopBuilder, characterCardCodec, aiFieldChanges, …
  components/   ManageCastSheet, GenerateAvatarSheet, TemporaryCharacterSheet, …
worker/         anima-sync
wrangler.toml   anima (static dist/)
docs/cloudflare-setup.md
```

---

## Next actions

1. Owner tweak/quirk pass (UI/behavior fixes noticed while using 1.0–1.2).
2. Continue product work in **this** folder only (Flutter Anima is separate).
