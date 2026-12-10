# Anima

Anima is a private, offline-first AI roleplay and worldbuilding studio that runs right in your browser (and installs like a native app on phone or desktop).

I built Anima because I wanted a place to run long, multi-character stories without sending my characters, worlds, or chat logs to a third-party chat host—and without having to wrestle with a massive desktop-only control panel just to play a scene on my phone. You bring your own NanoGPT API key, your entire library stays on your device, and there is no Anima account or middleman server.

If you're into solo or group character roleplay, deep worldbuilding, and long-running campaigns where characters actually remember what happened (and don't magically know things they weren't in the room for), grab it and make it yours.

## What Makes Anima Different

- **Built for real, long-form campaigns:** Most chat UIs start forgetting plot threads or hallucinating who knows what once a story passes a few dozen messages. Anima has a dedicated Living Memory engine designed for 400+ message group stories, with strict knowledge boundaries so secrets actually stay secret.
- **Playable on a phone without feeling stripped down:** Designed for one-handed use with cast chips, long-press steering shortcuts, clean drawers, and a calm, book-like reading experience. Popups take ownership of the screen (background locked) and stay above the soft keyboard; editing a long message scrolls inside a fixed sheet instead of jumping the page.
- **Worldbuilding and roleplay under one roof:** You don't have to build lore in one tool and copy-paste it into another. Anima's Creation Center lets you brainstorm a world with an AI collaborator and turn that session directly into lorebooks, character cards, personas, and a playable chat.
- **Private by default:** Your characters, personas, lorebooks, chats, and API key live locally in your browser's storage. Nothing leaves your device except the prompts you send to NanoGPT (and optional cloud sync if you decide to self-host your own Cloudflare R2 bucket). When a new build is deployed, Anima shows a quiet **New version available** banner on the Home screen so you can tap to restart without ever interrupting an active chat.

## How the Roleplay Engine Works

### Solo & Group Chats — With Real Scene Control

Anima treats group roleplay as a first-class experience rather than an afterthought.

- **Cast voice row:** Above the composer sits a quick-switch row for You and every character in the chat. Tap a character to let them speak next, or let Group React have the characters currently in the scene respond together in a single beat (characters who aren't present stay out of it).
- **Long-press steering:**
  - Long-press You to have the AI Impersonate your persona or draft a line with My line… when you know what you want to do but want help phrasing it.
  - Long-press any cast member for Guide AI, letting you quietly nudge what they should focus on or react to in their next turn without breaking immersion.
- **Manage cast mid-story:** Bring new characters into an ongoing chat, reorder or remove participants, spin up temporary NPCs on the fly for a tavern keeper or guard, or seamlessly turn a solo chat into a group scene (and back again).
- **Edit, Swipe, Rewrite, Rewind & Branch:** Every reply supports swiping for alternate takes, editing, regenerating, or targeted Rewrites. Want to see how a scene would have gone if you made a different choice? Rewind or Branch into a separate timeline (your memory state cleanly forks with the branch).
- **Paths (Brainstorming):** Stuck on what your character should do next? Open Paths to brainstorm a few grounded next-move options based on the current beat.

### Narrator, Director & Scene Moods

- **Narrator** cards let you drop centered staging beats into the chat—changing locations, advancing time, or moving characters in and out of the scene. Anima treats active Narrator staging as live scene law.
- **Director** notes give you an out-of-character steering whisper for the upcoming turn without cluttering the story itself.
- **Scene Moods & Author's Note** let you dial in the atmosphere of a scene on the fly.
- **RP Style Controls:** Set your preferred balance between dialogue and narration (Dialogue Heavy, Balanced, or Descriptive) plus a Strict Anti-OOC toggle globally or per chat. Anima also cleans up typography on send (`--` becomes —, `...` becomes …, with optional auto-wrapping for `"dialogue"`).

### Living Memory: Built for Long Stories

Instead of stuffing a giant, fragile summary blob into your prompt and hoping for the best, Anima uses a four-layer Living Memory system that works quietly in the background:

1. **Live Window:** Your recent messages stay verbatim so the immediate prose and banter never lose nuance.
2. **Now Checkpoint:** A lightweight snapshot of where the scene is, what time it is, and who's present—always subordinate to what's happening live right now.
3. **Canon:** Structured, atomic facts (events, secrets, promises, injuries, relationships, items, open threads) tagged with who actually knows each fact.
4. **Episodes:** Compressed chapter summaries of completed scenes so the plot stays intact across hundreds of messages without eating your context window.

### Why It Feels Better in Play

- **No secret leaks:** Every fact tracks who witnessed or learned it. Internal character thoughts don't bleed into another character's knowledge just because they're sharing a room. Private side scenes stay private, and characters who join a story halfway through don't magically know secrets from before they arrived.
- **Living story beats static cards & lore:** Your master Character cards, Personas, and Lorebooks stay untouched as clean starting baselines across every campaign. If a character loses a sword, leaves town, or changes allegiance during a playthrough, Living Memory takes priority over static cards and Lorebook entries that still reflect the starting state.
- **Silent & non-blocking:** Background folds run asynchronously on a dedicated memory model (configured in Settings → Memory) with no popup spam—just a subtle `— Memory synced up to here —` divider in the chat. Narrator scene changes and time skips automatically trigger a fold to close out the previous chapter. If a fold fails, the chat banner uses plain English (technical detail lives under Last fold error on the Memory Card); tapping **Retry** shows Retrying… then Updated or Still failed.
- **Full transparency & manual control:** Open the Living Memory drawer anytime to browse clean **Now**, **Threads**, **Facts & Secrets**, and **Episodes** tabs with live counts, instant cross-tab search, quick filters (Active only, Faded & resolved, Secrets only, By character), clear sorting, labeled priority selectors (`Priority: 5 · Core` down to `1 · Trivial`), safe two-step deletion with instant Undo for unwanted facts or stale episodes, and saved per-chat scroll position so closing and reopening puts you right back where you were. You can also trigger Summarize Now, Undo Last Fold, or Re-run Last Fold with a click.
- **Simple, plain-English settings:** Under Settings → Memory, pick a dedicated Memory model, choose a one-tap Memory Profile (`Light & Fast`, `Balanced Story`, or `Deep Chronicle`), and set how scene jumps, mid-story character joiners, and Lorebooks behave—with an optional collapsible **Advanced engine tuning** drawer if you ever want to tweak token budgets, timing, or sampling.
- **Prompt X-Ray ("What the AI Saw"):** Open any recent AI reply's menu and hit Inspect prompt to see the exact token breakdown, which lorebook entries fired, and which Canon facts or Episodes were injected (or withheld, and why). Diagnostics live strictly in memory for your current tab and are never saved to disk or synced.

## Worldbuilding & Library Tools

### Creation Center (Workshops)

Start with a rough premise and build an entire setting through conversation with a worldbuilder-focused AI collaborator (focused on geography, factions, culture, systems, and character foundations rather than pitching unwanted plotlines). Creation Center has its own AI profile (Settings → Creation Center AI) — model, sampling, Short/Normal/Long replies, and a context budget separate from main chat. From a workshop, Anima can:

- Generate or update a full Lorebook (and run gap audits to catch and fill missing details).
- Draft and update your cast of characters and your persona.
- Keep a World Summary (manual, Generate/Update with AI, or automatic background updates when older turns overflow the history budget) and an optional per-workshop guidance note, with live token totals and a Context estimate breakdown.
- Iterate on workshop replies with single-tap editing, long-press message options (Edit, Copy, Regenerate, Swipe, Rewind, Delete), inline `< 1/N >` swipes, and **Fix last** (saves corrections as a new swipe with a quick before/after diff review). Unsent composer drafts stay saved if you step out to Settings.
- Turn Narrator and Director drafts into clean, one-tap Copy blocks.
- Launch directly into **Play this world**, with an optional toggle to seed your world summary and opening scene straight into Living Memory from turn one.

### Characters, Personas & World Info

- **SillyTavern-compatible cards:** Import and export `.json` and `.png` character cards, organize them with categories, and track approximate token counts with live badges.
- **AI Field Wands:** Stuck on a character bio or lorebook entry? Use built-in field wands (Quick expand, More detail, Deep fill, Consistency check, Compact) powered by your chosen collaborator/build model.
- **Built-in Avatar Studio:** Generate character avatars directly through NanoGPT's image model catalog with saved avatar history so you can swap, export, or revisit earlier portraits.
- **Smart Lorebooks:** Attach global or chat-specific lorebooks with keyword triggers, configurable scan depth, token budgets, recursive scanning, and an optional toggle to let lorebooks scan public Living Memory.

### Appearance & Atmosphere

Anima's Theme Studio (Settings → Appearance) ships with **Hearthbound** as its default look—a warm, clothbound dark palette with muted brass accents, literary serif typography, soft rounded cards, and slim scrollbars designed for long reading sessions without glare.

- **Built-in presets:** Switch anytime between Hearthbound, Mirkwood Slate (cool forest slate), Rivendell Vellum (warm light parchment), classic Obsidian Gold, and more.
- **Full customization:** Tweak colors, border tones, font pairings, corner radius, text scale, avatar shapes, and solid vs. glass surfaces with a live chat-accurate preview.

## Your Data, Backups & Optional Cloud Sync

- **Local-first storage:** Everything lives in your browser's IndexedDB (`anima_pwa`). There is no central server watching your chats.
- **Archive (Recycle Bin):** Accidentally delete a chat, message, character, persona, lorebook, or workshop? Settings → Archive holds soft-deleted items so you can restore them cleanly or purge them for good.
- **Portable Backups (`.anima-backup`):** Export your entire library (including avatars, backgrounds, settings, and Archive) to a single file and restore it on another browser or device. Your NanoGPT API key is never included in backups.
- **Optional Self-Hosted Cloud Sync:** Want to hop between your desktop, phone, and tablet? You can deploy the included Cloudflare Worker + R2 bucket for manual Pull / Push sync with optional AES-256-GCM passphrase encryption. Sync covers your library, settings, and Archive (excluding API keys, sync credentials, avatars/backgrounds, and per-device font size).

## Getting Started & Technical Details

### Requirements

- Node.js (v18+ recommended)
- A NanoGPT API key (pay-as-you-go or subscription; browse and filter chat + image models right inside the app)

### Run Locally

```bash
git clone https://github.com/jwarren9393/Anima.git
cd Anima
npm install
npm run dev
```

Open **http://localhost:5173** in your browser, then:

1. Go to Settings → API & connection, paste your NanoGPT key, and save.
2. Pick your main chat model (and optionally a dedicated model under Settings → Memory for background folds, plus an image model for avatars).
3. Create a Persona and a Character (or import a `.json` / `.png` card under Characters → Import).
4. Hit **+ New** on Home to start a Solo chat, Group chat, or Creation Center workshop.

### Install as an App (PWA)

Open your local or deployed Anima URL in Chrome, Edge, or Safari and click Install / Add to Home Screen. The service worker caches the app shell for instant loading; AI completions and image generation require an internet connection to NanoGPT.

### Tech Stack

| Layer | Technology |
|------|------------|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 |
| Routing & Icons | React Router 7, Lucide React |
| Offline & Storage | Vite PWA (Workbox), Dexie 4 (IndexedDB) |
| Hosting & Sync (Optional) | Cloudflare Workers + R2 |
| Testing | Vitest 5 (`npm test` — 281 tests) |

### CLI Commands

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start local dev server on `:5173` |
| `npm test` | Run the Vitest suite |
| `npm run build` | Type-check and build production `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run deploy` | Build and publish the static app Worker |
| `npm run deploy:sync` | Publish the optional `anima-sync` Worker |

### Deeper Documentation

- [PROJECT_REFERENCE.md](PROJECT_REFERENCE.md) — Full architectural and persistence encyclopedia
- [docs/memory-system.md](docs/memory-system.md) — Canonical Living Memory & RP engine specification
- [docs/cloudflare-setup.md](docs/cloudflare-setup.md) — Hosting and optional R2 cloud sync setup
- [AGENTS.md](AGENTS.md) — Coding-agent guide and repo map

## Honest Scope

- Anima is inspired by SillyTavern's card and lore formats, not a 1:1 SillyTavern clone.
- Images (avatars and chat backgrounds) stay device-local and are intentionally excluded from cloud sync to keep snapshots fast and small.
- Clearing your browser's site data for Anima's origin wipes local storage—use Backup or Cloud Sync before clearing browser data.
