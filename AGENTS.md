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

**Phase:** Standalone repo + Cloudflare hosting/sync (**0.6.0-cloud**).

**Last updated:** 2026-12-06  
**Last agent action:** **Split from Flutter Anima** into `Anima-PWA` repo; added `anima` + `anima-sync` Workers; full Boundless/Ledger-style cloud sync (file LWW + settings stamp; no API key / no images); Settings → Cloud sync UI; Cloudflare setup doc. Flutter `web_pwa/` removed and `pwa-migration` stopped.

### What works today

- Library chat / characters / personas / lore / Creation Center / settings (prior PWA phases)
- Local `.anima-backup` create/restore (no API key)
- **Cloud sync** — Worker URL + token + optional passphrase; auto-sync when enabled
- Theme Studio Appearance; Data folder explainer; AI builders / wands / avatars (avatars local-only)

### What does NOT work yet

- Creation Center lore/character export polish, Play this world
- Character Compact / Expand / Base-on / Consistency menus; PNG import UI
- Cloud sync of avatars / backgrounds (intentionally skipped)
- Workers Builds GitHub connect (owner does in Cloudflare dashboard)

---

## Code map (high level)

```
src/
  db/           Dexie schema + change hooks for auto-sync
  sync/         Cloud sync (config, transport, merge, envelope, engine)
  screens/      UI including CloudSyncScreen
  services/     NanoGPT, library, backup, settings, …
worker/
  sync-worker.js + wrangler.toml   → anima-sync
wrangler.toml                      → anima (static dist/)
docs/cloudflare-setup.md
```

---

## Next actions

1. Owner: Cloudflare dashboard → connect GitHub `jwarren9393/Anima-PWA` to Worker `anima` (Workers Builds).
2. Continue product work in **this** folder only (Flutter Anima is separate).
3. Optional later: image sync, deeper Theme Studio, Creation Center export polish.
