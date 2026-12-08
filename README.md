# Anima

**Anima** is a personal AI character roleplay app that runs in your browser as an offline-first Progressive Web App.

You bring your own [NanoGPT](https://nano-gpt.com) API key. Characters, chats, lore, personas, and settings live on **this device** (IndexedDB). There is no Anima account and no Anima application server — just the app shell, your library, and NanoGPT for replies.

| | |
|--|--|
| **What it is** | SillyTavern-inspired RP/chat for phone and desktop browsers — **not** a full SillyTavern clone |
| **Where it runs** | Any modern browser; installable as a PWA |
| **AI backend** | [NanoGPT](https://docs.nano-gpt.com/) (OpenAI-compatible chat completions + image generation) |
| **Your data** | IndexedDB on this device; optional backup file and optional self-hosted cloud sync |
| **Repo** | [jwarren9393/Anima-PWA](https://github.com/jwarren9393/Anima-PWA) (product name: **Anima**) |
| **Version** | **1.5.0** |
| **Tests** | `npm test` (**254**) |

---

## Why Anima

Anima is built for people who want rich character roleplay without shipping their library to a third-party chat host.

- **Private by default** — library stays in the browser profile; your NanoGPT key never leaves the device except to talk to NanoGPT.
- **Phone-friendly** — designed for one-handed use: sticky headers, cast chips, long-press menus, fullscreen avatars.
- **Worldbuilding included** — Creation Center workshops turn brainstorming into lorebooks, cast cards, and playable chats.
- **Your models** — pick any NanoGPT chat or image model; favorites, categories, providers, and browse filters are remembered.

---

## Feature summary

**Chat & roleplay** — Solo and group chats; streaming with Stop; swipes; edit / delete / rewind / branch; Continue, Regenerate, Rewrite; Impersonate / My line… (long-press **You**); Guide AI (long-press cast); Narrator and Director cards; presence / scene law; scene moods; Paths; group react; Author’s Note; per-chat persona and lore; Living Memory (Card UI + quiet folds); Inspect prompt (What the AI saw — this tab only); RP style defaults + per-chat overrides; Manage cast mid-chat (reorder, temporary NPCs, solo↔group); on send, `--` → — and `...` → … (optional auto-wrap `"dialogue"`).

**Characters & personas** — SillyTavern-style JSON + PNG card import; categories; AI field wands (Quick expand / More detail / Deep fill); Consistency / Compact / Expand / Base on; AI card & persona builders; Generate avatar with model catalog + history; temporary NPCs; ~token badges.

**World & lore** — Global lorebooks with scan depth, budget, and recursive scan; keyword triggers; entry wands; consistency check + fix; per-chat lore picks; Compact lore.

**Creation Center** — World workshops; Create/Update lorebook (gap audit / Fill gaps); AI characters; Update cast; Create/Update persona; Start roleplay / Play this world; chat kit; tap workshop messages to edit or delete; Narrator/Director drafts show as separate **Copy** blocks.

**API & models** — NanoGPT key, credits, subscription toggle; category + provider filters (including **All providers**); Browse models with expandable descriptions, **Copy** model id, context / speed / TTFT filters; favorites; separate image model for avatars.

**Look & data** — Theme Studio (Appearance) defaults to **Hearthbound** (clothbound literary dusk), with **Mirkwood Slate**, **Rivendell Vellum**, and classic **Obsidian Gold** among the presets; live chat-accurate bubble preview (*actions* / "dialogue"), soft border token, slim scrollbars, text scale / glass·solid / avatar shape; **Archive** recycle bin (Settings → Archive); local `.anima-backup` (includes Archive, never the API key); **cloud sync** via manual Pull / Push to your own Cloudflare Worker + R2 — syncs everything (including Archive) except API key, sync credentials, images, and font size. Mid-chat / mid-workshop Settings Back returns you to that screen.

---

## Getting started

### Run locally

```bash
git clone https://github.com/jwarren9393/Anima-PWA.git
cd Anima-PWA
npm install
npm run dev
```

Open **http://localhost:5173**, then:

1. **Settings → API & connection** — paste your NanoGPT key and Save.
2. Pick a chat model (and optionally an image model for avatars).
3. Create a persona and a character — or import a `.json` / `.png` card under **Characters → Import**.
4. From Home, start a **Solo** or **Group** chat, or open **Creation Center** to build a world first.

### Use it like an app

In Chrome / Edge / Safari (supported browsers), open the deployed or local site and use **Install** / **Add to Home Screen**. The service worker caches the shell so the UI loads offline; chat and image calls still need network access to NanoGPT.

---

## A quick tour

### Home

Chat history (solo + group), Creation Center world tiles, and a **New** button for Solo / Group / Creation Center.

### Chat

Minimal chrome with a voice row above the composer (**You** + cast). Long-press **You** for Impersonate / My line…; long-press a cast name for Guide AI. The ⋮ menu covers persona, Author’s Note, memory, Manage cast, export/import, and settings shortcuts. Narrator / Director / scene moods live near the composer.

### Settings hub

| Area | What it’s for |
|------|----------------|
| **API & connection** | Key, credits, chat + image model catalogs |
| **Personas / Characters / Lore** | Your library editors |
| **Creation Center** | World workshops and export into playable chats |
| **Generation / Memory / Global prompts / Collaborator / Builds** | Sampling, Living Memory engine, system prompts, wand notes, card-build model |
| **Appearance** | Theme Studio |
| **Archive** | Soft-deleted chats, messages, cards, lore, workshops — restore or delete forever |
| **Backup / Cloud sync / Data** | Local backup (incl. Archive), optional Worker sync, IndexedDB explainer |

---

## Your data

| Store | What lives there |
|-------|------------------|
| **IndexedDB** (`anima_pwa`) | Chats, characters, personas, lore, workshops, settings, drafts, avatars, Archive |
| **`.anima-backup`** | Portable JSON export you download/share yourself — includes Archive; **no API key** |
| **Cloud sync** (optional) | One encrypted-or-plain snapshot on **your** R2 bucket via `anima-sync` — includes Archive; **no API key, no sync token, no images, no font size** |

Clearing site data for this origin wipes the local library. Use Backup (or cloud sync) before that.

---

## Security

- The NanoGPT key is stored only in IndexedDB on this device (`ApiKeyService`).
- Backups and cloud snapshots **never** include the API key, sync token, or passphrase.
- Avatars and chat backgrounds stay **device-local** (not cloud-synced). Font size (textScale) is device-specific.
- Never commit keys or `.env` secrets to git.

---

## Develop & deploy

| Command | Purpose |
|---------|---------|
| `npm run dev` | Vite on :5173 |
| `npm test` | Vitest |
| `npm run build` | Production `dist/` |
| `npm run deploy` | Build + publish the `anima` Worker (static app) |
| `npm run deploy:sync` | Publish the `anima-sync` Worker (after R2 + `SYNC_TOKEN`) |

Hosting and sync setup: [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md).

---

## Docs in this repo

| Document | Audience |
|----------|----------|
| **This README** | Visitors and users — what Anima is and how to start |
| [`AGENTS.md`](AGENTS.md) | Coding agents — current status, roadmap, code map |
| [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md) | Full technical encyclopedia (architecture, screens, persistence) |
| [`docs/cloudflare-setup.md`](docs/cloudflare-setup.md) | Cloudflare Workers + R2 sync |
| [`docs/memory-system.md`](docs/memory-system.md) | Living Memory & RP engine (engineering) |

---

## Limits (honest)

- Not full SillyTavern parity (by design).
- Image cloud sync is intentionally skipped.
- Personal app — bring your own NanoGPT key; not an app-store product.
