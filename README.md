# Anima PWA

Offline-first Progressive Web App for **Anima** — private AI character chat — matching Flutter Anima build **83** behavior where it matters for phone/browser use.

| | |
|--|--|
| Repo | [jwarren9393/Anima-PWA](https://github.com/jwarren9393/Anima-PWA) (public) |
| Status | **1.0.0** — Creation Center export/Play, card AI tools, CC polish; Cloudflare hosting + optional cloud sync |
| Stack | React · TypeScript · Vite · Tailwind · Dexie · PWA · Workers |
| Hosting | `anima` Worker (static assets) |
| Sync | Optional `anima-sync` Worker + R2 (no API key, no images) |
| Tests | `npm test` |
| Docs | [`AGENTS.md`](AGENTS.md) · [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md) · [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md) |

The Flutter app lives in a **separate** private/public repo (`jwarren9393/Anima`) and is not built from this tree.

---

## Quick start

```powershell
cd "C:\Users\Jay\Git and Cursor\Git Repos\Anima-PWA"
npm install
npm run dev
```

Open **http://localhost:5173**

---

## Deploy

```powershell
npm run deploy          # build + publish anima Worker
npm run deploy:sync     # publish anima-sync Worker (after R2 bucket + SYNC_TOKEN)
```

GitHub → Cloudflare Workers Builds: connect this repo in the dashboard (see [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md)).

---

## What you can do

1. **Backup / restore** — Local `.anima-backup` (Settings → Backup). API key never included.
2. **Cloud sync** — Optional (Settings → Cloud sync). Your Worker + R2; never syncs API key or images.
3. **API & connection** — NanoGPT catalog, favorites, subscription, credits.
4. **Home + chat** — Solo/Group RP chat with Flutter-parity ⋮ menu and steering.
5. **Characters / Personas / Lore / Creation Center** — editors, AI builders, wands, workshops; workshop ⋮ lorebook (gap-audit/Fill gaps), characters, Update cast, Create/Update persona, Start roleplay, **Play this world**, chat kit; character/persona ⋮ Compact / Expand / Base on (+ Consistency on characters).
6. **Generation / Global prompts / Collaborator / Builds / Appearance** — full settings screens.

---

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Vite on :5173 |
| `npm test` | Vitest |
| `npm run build` | Production `dist/` |
| `npm run deploy` | Build + `wrangler deploy` (app Worker) |
| `npm run deploy:sync` | Deploy sync Worker |

---

## Security

- NanoGPT key stays in IndexedDB on this device only.
- Backups and cloud snapshots never include the key, sync token, or passphrase.
- Avatars / chat backgrounds stay device-local (not cloud-synced in this pass).
