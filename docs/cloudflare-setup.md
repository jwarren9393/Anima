# Cloudflare setup: hosting, GitHub auto-deploy, cloud sync

Anima PWA uses **two** Cloudflare Workers (same shape as Ledger):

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
2. Choose **GitHub**, authorise the Cloudflare GitHub App for `jwarren9393/Anima-PWA`.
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

Merge rules: newest **file** stamp wins that whole file; **settings** use one bag-wide stamp. Optional AES-256-GCM passphrase (same on every device).

### 3.1 One-time provisioning
```powershell
npx wrangler r2 bucket create anima-sync
npx wrangler deploy -c worker/wrangler.toml
npx wrangler secret put SYNC_TOKEN -c worker/wrangler.toml
```
Paste a long random token when asked. Keep your own copy — Cloudflare will not show it again.

`worker/wrangler.toml` holds non-secret config: R2 binding, `OBJECT_KEY`, `ALLOWED_ORIGIN` (comma-separated browser origins). After the first app deploy, the live app origin is already listed; add a custom domain later if you use one, then redeploy the sync Worker.

Quick check:
```powershell
curl.exe -H "Authorization: Bearer <token>" https://anima-sync.<account>.workers.dev/ping
curl.exe https://anima-sync.<account>.workers.dev/ping
```
First → `{"ok":true,...}`; second → `401`.

### 3.2 Adding a device
**Settings → Cloud sync** → paste Sync Worker URL + token (+ passphrase if used) → **Test connection** → turn sync on. First device uploads; later devices merge (newest edit wins).

### 3.3 Limits
- One R2 object; uploads over **10 MB** are rejected.
- Auto-sync on open, foreground, online, and ~20 s after edits.
- Wipe cloud copy: `npx wrangler r2 object delete anima-sync/anima-data.json --remote`.
