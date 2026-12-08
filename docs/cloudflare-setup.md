# Cloudflare setup: hosting, GitHub auto-deploy, cloud sync

Anima uses **two** Cloudflare Workers (same shape as Ledger):

| Worker | Config | What it is | URL |
|---|---|---|---|
| `anima` | `wrangler.toml` (repo root) | Serves the built PWA (`dist/`) with Workers Static Assets | `https://anima.<account>.workers.dev` |
| `anima-sync` | `worker/wrangler.toml` | Token-protected API that stores one JSON snapshot in R2 (`anima-sync`) | `https://anima-sync.<account>.workers.dev` |

## 1. Hosting the PWA (`anima` Worker)

- `wrangler.toml` → `name = "anima"`, `assets = { directory = "./dist", not_found_handling = "single-page-application" }`.
- `public/_headers` (copied to `dist/_headers` by Vite): `no-cache` on `/`, `/index.html`, `/sw.js`, `/manifest.webmanifest`; long-cache on `/assets/*`.
- Manual deploy:
  ```powershell
  npm run build
  npx wrangler deploy
  ```
  Or: `npm run deploy`

## 2. GitHub auto-deploy (Workers Builds) — dashboard steps

The `anima` Worker can be redeployed any time with `npx wrangler deploy`. Linking **GitHub → Workers Builds** needs the Cloudflare dashboard (one-time):

1. Cloudflare dashboard → **Workers & Pages** → **anima** → **Settings** → **Builds** → **Connect**.
2. Choose **GitHub**, authorise the Cloudflare GitHub App for `jwarren9393/Anima`.
3. Set: **Production branch** `main` · **Build command** `npm run build` · **Deploy command** `npx wrangler deploy` · **Root directory** `/`.
4. Add build variable `NODE_VERSION` = `22`.
5. Save, then push to `main` (or **Retry build**).

Do **not** connect `anima-sync` to GitHub unless you add a separate build for it — deploy that Worker by hand.

## 3. Cloud sync (`anima-sync` Worker + R2)

Optional. Anima works fully offline; sync only runs after **Settings → Cloud sync** is configured.

### What syncs / what never syncs

| Included | Never included |
|---|---|
| Library JSON files (chats, characters, personas, lore, workshops, drafts, roadway, categories, settings file, active persona id) | NanoGPT API key |
| Non-secret preference keys (model, sampling, Theme Studio, etc.) | Sync Worker URL / token / passphrase |
| | Avatars and chat backgrounds (images stay device-local) |

Sync behavior: manual **Pull** / **Push** overwrite (full snapshot replace). Pull overwrites local library/settings except device-local text scale, API key, and sync credentials. Push overwrites the cloud snapshot. Optional AES-256-GCM passphrase (same on every device).

### 3.1 One-time provisioning
```powershell
npx wrangler r2 bucket create anima-sync
copy worker\allowed-origins.local.example worker\allowed-origins.local
# Edit worker/allowed-origins.local — replace <your-account> with your real
# app URL (the address where Anima opens, e.g. https://anima.YOURNAME.workers.dev)
npm run deploy:sync
npx wrangler secret put SYNC_TOKEN -c worker/wrangler.toml
```
Paste a long random token when asked. Keep your own copy — Cloudflare will not show it again.

**What “ALLOWED_ORIGIN / CORS” means (plain English):**  
Browsers only let your *live Anima website* talk to the sync Worker if the Worker recognizes that website’s address. That allow-list is `ALLOWED_ORIGIN`. Your personal live URL stays in **`worker/allowed-origins.local`** on your PC (gitignored — not on GitHub). `npm run deploy:sync` reads that file and uploads it to Cloudflare. If you add a custom domain later, add that URL to the same local file and run `npm run deploy:sync` again.

`worker/wrangler.toml` holds shared non-secret config (R2 binding, `OBJECT_KEY`).

Quick check:
```powershell
curl.exe -H "Authorization: Bearer <token>" https://anima-sync.<account>.workers.dev/ping
curl.exe https://anima-sync.<account>.workers.dev/ping
```
First → `{"ok":true,...}`; second → `401`.

### 3.2 Adding a device
**Settings → Cloud sync** → paste Sync Worker URL + token (+ passphrase if used) → **Test connection**. Use **Push** to upload this device’s snapshot, or **Pull** to replace local data with the cloud snapshot (overwrite — not a three-way merge).

### 3.3 Limits
- One R2 object; uploads over **10 MB** are rejected.
- Sync is manual Pull / Push only (no background auto-merge).
- Wipe cloud copy: `npx wrangler r2 object delete anima-sync/anima-data.json --remote`.
