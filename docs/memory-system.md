# Anima — Living Memory System & RP Engine Spec

> **Status:** Phase **6 complete** — Living Memory overhaul finished (Prompt X-Ray + RP style + optional Workshop Canon seed).  
> **Last updated:** 2026-12-07  
> **Authority:** This file is the canonical engineering contract for memory work. Agents must also read [`AGENTS.md`](../AGENTS.md) and [`PROJECT_REFERENCE.md`](../PROJECT_REFERENCE.md) before changing `src/`.  
> **Master plan source:** *Anima — Memory System Overhaul & RP Engine Master Plan* (owner kickoff).  
> **Platform stance:** Anima (this repo) is the sole primary product. **One-way** legacy `.anima-backup` / `anima_backup_v1` import (plus `memorySummary` migration) is required. **Two-way** export back to the archived Flutter app is explicitly dropped. Never port Living World.

---

## Table of contents

1. [Problem statement](#1-problem-statement)
2. [Locked product decisions](#2-locked-product-decisions)
3. [Three-layer architecture](#3-three-layer-architecture)
4. [Seven invariants](#4-seven-invariants)
5. [Phase 0 codebase audit](#5-phase-0-codebase-audit)
6. [TypeScript data contracts](#6-typescript-data-contracts) (incl. [§6.1 entityLabels](#61-entitylabels-lifecycle-locked--closes-b14))
7. [Persistence, backup, sync](#7-persistence-backup-sync)
8. [Pass 1 — Extract](#8-pass-1--extract)
9. [Pass 2 — Patch Curate](#9-pass-2--patch-curate) (incl. [§9.5 Episode visibility](#95-episode-visibility-tagging-public-vs-private--locked))
10. [Patch applier & rollback](#10-patch-applier--rollback)
11. [Narrator scene / time-jump triggers](#11-narrator-scene--time-jump-triggers)
12. [Background scheduler](#12-background-scheduler)
13. [Retrieval, ranking & token budgets](#13-retrieval-ranking--token-budgets)
14. [Prompt assembly order & precedence](#14-prompt-assembly-order--precedence)
15. [Adjacent engine alignment](#15-adjacent-engine-alignment)
16. [`/settings/memory` hub](#16-settingsmemory-hub)
17. [Memory Card UI](#17-memory-card-ui)
18. [Legacy migration](#18-legacy-migration)
19. [Phase 6 — Prompt X-Ray & RP style](#19-phase-6--prompt-x-ray--rp-style)
20. [Test matrix](#20-test-matrix)
21. [Phased roadmap checklist](#21-phased-roadmap-checklist)

---

## 1. Problem statement

Anima’s primary play pattern is **Creation Center → cast / lorebook / persona → long-form group roleplay** (~400+ messages, ~20–25+ Episodes). The pre-overhaul memory stack was a single markdown **Scene + Ledger + `[pin]`** string (`memorySummary`) with an integer **index cursor** (`memoryCoveredCount`).

That design fails for long group campaigns:

| Failure mode | Why it hurts |
|--------------|--------------|
| Secret / witness leaks | Ledger bullets use fragile display names; Episodes do not exist; retrieval is not speaker-scoped by canonical IDs |
| Index drift | Deletes, rewinds, and Archive mutate `messages[]` while `memoryCoveredCount` stays a raw index |
| Swipe amnesia / wrong fold text | Summarize reads `message.text`, not the active swipe (`messageDisplayText`) |
| Full-rewrite summarizer | One LLM pass rewrites the whole ledger → truncation, pin soup, wording drift |
| Mid-chat joiners | Catch-up is a raw 5-message snippet; memory filter ignores `castJoinedAt` |
| Absent group reactors | Group react can include cast who are not in the current scene |
| Stale “Scene” vs Live Law | Folded Scene is not labeled as a checkpoint subordinate to Narrator Late Law |
| UI noise / no dedicated engine | Summarize shares the chat model; settings live under Sampling; Memory sheet is raw markdown |

This overhaul **fully replaces** Scene / Ledger / `[pin]` with a four-part Living Memory model (Live Window + Episodes + Canon + Now Checkpoint), while keeping legacy fields as a **read-only migration fallback**.

---

## 2. Locked product decisions

| Decision | Lock |
|----------|------|
| Primary play | Group RP first; knowledge boundaries are invariants, not optional tags |
| Scene camera (v1) | Single active scene at a time; Narrator drives scene / time jumps; no split-party multi-room state |
| Epistemic model (v1) | Truth-scoped `knownBy` (`'public'` \| entity IDs). Belief/deception deferred; keep schemas additive |
| Relationships (v1) | `type: 'relationship'` Canon facts — no pair-matrix UI |
| Compute | Dedicated memory model + multi-pass NanoGPT calls approved; folds are **async / non-blocking** |
| Replacement | Full replace of Scene/Ledger/`[pin]` — do not patch forever |
| UI noise | Silent background folds; subtle divider + passive status; **no** routine toast spam |
| Legacy backups | **One-way** import of `anima_backup_v1` + migrate legacy `memorySummary`; **no** Flutter round-trip requirement |
| Out of scope | Living World; image cloud sync; inventing unrelated prompt rules outside Phase 6 cleanup |

---

## 3. Three-layer architecture

| Layer | Contents | Role |
|-------|----------|------|
| **Live Window** | Unfolded raw messages (`keepRecent` + history token budget) | Exact verbatim prose of the current beat |
| **Episodes** | Compressed stretch/scene records | Prevent plot amnesia without flat bullet sprawl |
| **Canon** | Structured atomic facts with mandatory `knownBy` | Fix wrong-knowledge leaks; replace `[pin]` soup |
| **Now Checkpoint** | Fold-time snapshot (`asOfMessageId`, location, time, present, scene summary) | Anchor scene state across folds; **subordinate** to Live Messages & Active Scene Law |

Prompt authority (Invariant 7):

**Live Messages & Active Narrator Scene Law > Living Memory (Canon & Episodes) > Static Lorebook**

---

## 4. Seven invariants

### Invariant 1 — Episode visibility scoping (zero secret-leak)

- Never retrieve Episodes by entity overlap alone.
- Every Episode carries:
  - `visibility: 'public' | 'private'`
  - `presentEntityIds: EntityId[]`
  - optional `knownByOverride?: EntityId[]`
- For speaker `S`, hard-filter **before** scoring:

```text
episode.visibility === 'public'
  || episode.presentEntityIds.includes(S)
  || episode.knownByOverride?.includes(S)
```

### Invariant 2 — Now Checkpoint vs Active Scene Law

- `Now` is a checkpoint as of `asOfMessageId`, not live truth.
- Prompt header must state it is superseded by recent messages and Active Scene Law.
- `NarratorService.activeSceneLawBlock` + `PresenceService` movement deltas win over stale location/presence.

### Invariant 3 — Canonical entity IDs & internal-thought isolation

- Store IDs only: `character.id`, reserved `'user'` (active persona), or `'npc:<slug>'` for temporary NPCs.
- Maintain **`entityLabels: Record<EntityId, string>` on `ChatMemoryState` itself** — persisted inside `memoryV2` in `anima_chats.json` (see §6.1). Labels must survive reload, backup, sync, and **B14** gaps (`characterOverrides` / `personaOverride` / `chatLorebook` are **not** serialized today). Never resolve display names for prompt/UI solely from live unsaved overrides.
- Resolve model-emitted names → IDs via alias table during Curate.
- Pass 1 receives per-message presence **and** uses `observableRpTextForOthers` so internal monologues never enter other characters’ `knownBy` merely because they share a room.

### Invariant 4 — Deterministic patch-based Pass 2 + rollback

- Pass 2 **never** regenerates the full Canon array.
- Emit schema-validated patch ops keyed by stable `id`.
- On JSON/schema/network failure: abort; **do not** advance `coveredThroughMessageId`.
- Before commit: store `lastFoldSnapshot` for Undo / Re-run.

### Invariant 5 — Message-ID anchoring + Paths / swipes / edits

- Cursors and episode bounds use **message IDs**, never array indices.
- Fold **active swipe** content only (`messageDisplayText`).
- Paths branching deep-clones `memoryV2`.
- Edits/deletes inside folded range set `dirtySinceMessageId` (quiet indicator).

### Invariant 6 — Token budgets, anti-pin-soup decay, Narrator time-skips

- Hard per-turn Canon / Episode token caps (settings).
- Rank: user-boosted > high importance open > recently mentioned > entity overlap; drop lowest when over budget.
- Auto-fade stale low-importance (`importance <= 2`) unmentioned `open` facts after `N` folds.
- Facts with `status === 'faded'` or `status === 'superseded'` stay in `ChatMemoryState` for audit but are **excluded from default prompt injection** (§13.2) so stale and updated wording never co-appear.
- Memory fold **input** includes Narrator/Director (role-tagged). Scene/time-jump Narrator cards auto-trigger a background fold.

### Invariant 7 — Precedence, adjacent systems, sync budget

- Living playthrough Canon supersedes contradictory static World Info.
- Keep legacy `memorySummary` as read-only fallback after migration.
- Keep `ChatMemoryState` compact for `anima-sync` **10 MB** object ceiling (no raw transcripts inside Canon/Episodes; ≤1–2 rollback snapshots; prune ancient faded trivia).

---

## 5. Phase 0 codebase audit

### 5.1 Touchpoints (current PWA)

| Area | Primary files | Role today |
|------|---------------|------------|
| Turn assembly | `src/services/chatTurnService.ts` | System → memory → catch-up → history → post-history → Late Law / Director / guides |
| Legacy memory | `src/services/chatContextService.ts`, `src/models/memorySummary.ts` | Scene/Ledger/`[pin]` summarize + `selectHistory` by index |
| Presence | `src/services/presenceService.ts` | History/memory/narrator knowledge filters; scene snapshots |
| Catch-up | `src/services/catchUpBlock.ts` | Mid-join raw snippets (`joinIndex - 5` … `joinIndex`) |
| Narrator / Director | `src/services/narratorService.ts`, `directorService.ts` | Active Scene Law; pending Director |
| Lorebook | `src/services/lorebookService.ts` | Keyword scan → inject into **system** prompt |
| Group react | `src/services/groupReplyService.ts` + `ChatScreen` | Multi-speaker beat; uses `speakingAs: speakers[0]` for turn build |
| Cast / join | `src/services/chatService.ts` (`updateSessionCast`) | Sets `castJoinedAt[id] = messages.length` for newcomers |
| Paths branch | `ChatScreen.branchFrom` | Shallow session clone + truncated messages |
| Paths ideas | `src/services/roadwayService.ts` | Player next-message brainstorm (**not memory**) |
| Settings | `settingsService` + `/settings/memory` (+ Sampling history budget) | Memory model/cadence/budgets; legacy `context_summarize_*` fallback |
| Backup / sync | `backupService`, `src/sync/*` | Documents include chats; sync object ≤ 10 MB |
| Chat model | `src/models/chat.ts` | `memorySummary?`, `memoryCoveredCount?` |

### 5.2 Existing PWA memory wiring bugs (fix in Phases 1–3)

| ID | Bug | Evidence / impact | Fix phase |
|----|-----|-------------------|-----------|
| **B1** | Coverage cursor is an **array index** (`memoryCoveredCount`) | Deletes / rewind / Archive shift indices; covered range drifts or overshoots | Phase 1 (message-ID cursor) |
| **B2** | Rewind / truncate does not clamp or dirty memory cursor | `rewindTo` slices messages but leaves `memoryCoveredCount` unchanged | Phase 1 + 2 dirty flag |
| **B3** | Summarize transcript uses `message.text`, not active swipe | `ChatContextService.buildSummarizeMessages` ignores `swipes` / `swipeIndex` | Phase 2 extract input |
| **B4** | Paths branch shallow-copies memory with truncated history | `branchFrom` spreads session; covered count can exceed branch length; timelines share one summary | Phase 1 deep-clone `memoryV2` + cursor repair |
| **B5** | `filterMemoryForCharacter` accepts `joinedAtMessageCount` but **never uses it** | Mid-joiners still see name-tagged private ledger lines from before they joined | Phase 3 join onboarding |
| **B6** | Catch-up is omniscient-ish raw chat, not `knownBy`-aware | `buildCatchUpBlock` dumps last ≤5 pre-join messages | Phase 3 |
| **B7** | Group react has no presence guard on speaker list | `generateGroupBeat` can include absent cast; history filtered only for `speakers[0]` | Phase 3 |
| **B8** | Lorebook sits inside system prompt with no Living Memory precedence law | Lore can outweigh folded facts; no “lore scans Now/Canon” option | Phase 3 |
| **B9** | Auto-summarize uses **chat model** + hardcoded `maxTokens: 800` | Ignores `ChatContextService.summarizeSampling` (1024–4096); no dedicated memory model | Phase 2 |
| **B10** | No Narrator scene/time-jump fold trigger | Only message-count cadence in `maybeAutoSummarize` | Phase 2 |
| **B11** | Memory sheet is raw markdown; routine summarize can block UI (`summarizeNow` sets streaming) | Poor group UX; toast lore noise unrelated but style noise exists | Phases 4–5 |
| **B12** | Witness tags use **display names**, not canonical IDs | Rename / temp NPC / persona swap breaks filters | Phases 1–3 |
| **B13** | Full-document summarize rewrite | Silent truncation / pin loss under long campaigns | Phase 2 patch curate |
| **B14** | `ChatSession.characterOverrides` / `personaOverride` / `chatLorebook` exist on the type but are **not** serialized in `chatSessionToJson` / `FromJson` | Temp NPC / override display names vanish on reload if memory relied on them | Phase 1: persist labels only via `memoryV2.entityLabels` (§6.1); do not depend on overrides |

### 5.3 `RoadwayService` disposition (**locked**)

**Verdict: Keep fully decoupled. Do not integrate into Living Memory. Do not deprecate in this overhaul.**

| Question | Answer |
|----------|--------|
| What is it? | Paths brainstorming: invents numbered first-person **player** next-message options (`buildMessages` / `parseOptions` / combine). |
| Overlap with memory? | **None.** It only reads a short recent chat slice for brainstorming context. It does not read/write `memorySummary` / Canon / Episodes. |
| `anima_roadway_cache.json`? | Listed in `DOCUMENT_FILE_NAMES` for backup/sync whitelist (legacy import). **App code never reads or writes this file** today. Keep the whitelist entry for one-way legacy backup import. Do not reinvent a roadway cache for memory. |
| Settings? | `roadway_guidance_note` under Collaborator settings — orthogonal to `/settings/memory`. |
| Phase 3 action | Explicit **no-op** on Roadway except documenting this disposition. Optional future unused-cache cleanup is out of memory scope. |

---

## 6. TypeScript data contracts

> Implementation home (Phase 1 done): `src/models/memoryV2.ts` (+ `memoryCursor.ts`, `memoryMigrationService.ts`). Names below are normative.

```ts
/** Canonical entity id — never a raw display name. */
export type EntityId = string
// Examples: character.id | 'user' | `npc:${slug}`

export type CanonFactType =
  | 'relationship'
  | 'event'
  | 'secret'
  | 'promise'
  | 'thread'
  | 'goal'
  | 'injury'
  | 'item'
  | 'world'
  | 'rule'
  | 'other'

export type CanonFactStatus = 'open' | 'resolved' | 'faded' | 'superseded'

export type CanonFact = {
  id: string
  type: CanonFactType
  text: string
  /** 'public' or list of EntityIds who know this truth. Mandatory. */
  knownBy: 'public' | EntityId[]
  importance: 1 | 2 | 3 | 4 | 5
  status: CanonFactStatus
  entities: EntityId[]
  sourceMessageIds: string[]
  createdAt: string
  updatedAt: string
  lastMentionedFold: number
  userBoosted?: boolean
  /** Forward-compat (unused in v1). */
  epistemicKind?: 'truth' | 'belief'
  believedBy?: EntityId[]
  /** When status === 'superseded'. */
  supersededById?: string
}

export type EpisodeVisibility = 'public' | 'private'

export type MemoryEpisode = {
  id: string
  startMessageId: string
  endMessageId: string
  title: string
  synopsis: string
  entities: EntityId[]
  presentEntityIds: EntityId[]
  visibility: EpisodeVisibility
  knownByOverride?: EntityId[]
  sceneMeta?: {
    location?: string
    timeLabel?: string
    timeJump?: boolean
  }
  createdAt: string
}

export type NowCheckpoint = {
  asOfMessageId: string
  location: string
  timeLabel: string
  presentEntityIds: EntityId[]
  sceneSummary: string
  updatedAt: string
}

export type MemoryFoldSnapshot = {
  savedAt: string
  coveredThroughMessageId: string | null
  foldCount: number
  canon: CanonFact[]
  episodes: MemoryEpisode[]
  now: NowCheckpoint | null
}

export type MemoryRunStatus =
  | { state: 'idle' }
  | { state: 'running'; startedAt: string; reason: string }
  | { state: 'error'; at: string; message: string; retryable: boolean }

export type ChatMemoryState = {
  version: 2
  coveredThroughMessageId: string | null
  foldCount: number
  dirtySinceMessageId?: string | null
  /**
   * Persisted display-name map for every EntityId ever referenced by this
   * chat's Canon / Episodes / Now / knownBy. Lives ON memoryV2 (not session
   * overrides). See §6.1.
   */
  entityLabels: Record<EntityId, string>
  canon: CanonFact[]
  episodes: MemoryEpisode[]
  now: NowCheckpoint | null
  lastFoldSnapshot?: MemoryFoldSnapshot | null
  /** Quiet scheduler / UI status — may be omitted from sync if desired; prefer persist last error only. */
  lastRun?: MemoryRunStatus
  migratedFromLegacyAt?: string
}

/** Additive field on ChatSession (Phase 1). */
// memoryV2?: ChatMemoryState
// Keep legacy:
// memorySummary?: string
// memoryCoveredCount?: number  // legacy index; stop writing after migration

### 6.1 `entityLabels` lifecycle (locked — closes B14)

`entityLabels` is the **sole durable name source** for Living Memory UI, Pass 2 alias tables, and prompt formatting. It is serialized inside `memoryV2` on the chat document and therefore rides through IndexedDB, `.anima-backup`, and cloud sync automatically.

| Rule | Detail |
|------|--------|
| **Persist on state** | Always write/read `entityLabels` with `ChatMemoryState`. Never store memory-critical labels only on `characterOverrides`, `personaOverride`, or live Character rows. |
| **`'user'`** | Always present once memory exists: `entityLabels['user'] =` active persona display name at last upsert (fallback `'User'`). Persona renames upsert the label; the id stays `'user'`. |
| **Active cast** | On cast add / rename / fold / migration: upsert `entityLabels[character.id] = character.name`. |
| **Temporary NPCs** | Assign stable `npc:<slug>` once; upsert that id → display name into `entityLabels` at creation **and** whenever the temp name is edited — even if `characterOverrides` is lost on reload (B14). |
| **Removed cast** | **Do not delete** their `entityLabels` entry. Facts/Episodes may still reference them; chips render from the stale label (“Former: Name” optional in UI later). |
| **Renames** | Update the label string for the same EntityId; never rewrite historical `knownBy` / `entities` arrays to a new id because of a rename. |
| **Upsert helper** | Phase 1 ships `upsertEntityLabel(state, id, label)` used by migration, cast changes, Pass 2 alias resolution, and manual Card edits. |
| **Alias table at fold time** | Built as: current cast + persona nicknames **merged over** persisted `entityLabels` (live names win for matching; persisted labels remain for absent ids). |
| **Paths branch** | Deep-clone includes `entityLabels` verbatim. |

B14 serialization gaps for overrides/lorebook remain a separate chat-cast concern; Living Memory **must not** wait on fixing those fields to render or filter correctly after reload.

export type MemoryPatchOp =
  | {
      op: 'add_fact'
      fact: Omit<CanonFact, 'createdAt' | 'updatedAt' | 'lastMentionedFold'> & {
        createdAt?: string
        updatedAt?: string
        lastMentionedFold?: number
      }
    }
  | {
      op: 'update_fact'
      id: string
      patch: Partial<Pick<CanonFact, 'text' | 'type' | 'entities' | 'importance' | 'userBoosted'>>
    }
  | { op: 'add_known_by'; id: string; entityIds: EntityId[] }
  | { op: 'remove_known_by'; id: string; entityIds: EntityId[] }
  | { op: 'set_status'; id: string; status: CanonFactStatus; supersededById?: string }
  | { op: 'set_importance'; id: string; importance: 1 | 2 | 3 | 4 | 5 }
  | {
      op: 'supersede_fact'
      id: string
      replacement: MemoryPatchOp & { op: 'add_fact' }
    }
  | { op: 'fade_fact'; id: string }
  | { op: 'append_episode'; episode: Omit<MemoryEpisode, 'createdAt'> & { createdAt?: string } }
  | { op: 'update_now'; now: NowCheckpoint }

export type MemoryBehaviorPresetId =
  | 'balanced_chronicle'
  | 'strict_intrigue'
  | 'light_adventure'

export type MemorySettings = {
  memoryModelId: string | null // null → fall back to main chat model once, but UI prefers dedicated
  temperature: number
  maxTokens: number
  topP: number
  foldEvery: number
  keepRecent: number
  autoFoldOnNarratorSceneOrTimeJump: boolean
  autoFadeAfterFolds: number
  canonTokenBudget: number
  episodeTokenBudget: number
  behaviorPreset: MemoryBehaviorPresetId
  customInstructions: string
  lorebookScansMemory: boolean
  /** Mid-chat joiner default onboarding. */
  joinerOnboarding: 'none' | 'public' | 'custom'
}
```

### Entity ID helpers (normative rules)

```ts
export const USER_ENTITY_ID: EntityId = 'user'

export function npcEntityId(slug: string): EntityId {
  return `npc:${slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
}

/** Alias table for Pass 2 resolution: lower(name|nickname) → EntityId */
export type EntityAliasTable = Record<string, EntityId>
```

---

## 7. Persistence, backup, sync

### 7.1 Chat document (`anima_chats.json`)

- Add optional `memoryV2` on each session JSON (Phase 1 `chatSessionToJson` / `FromJson`).
- **Keep writing** legacy `memorySummary` / `memoryCoveredCount` until a chat is migrated; after migration:
  - Retain `memorySummary` as read-only fallback string (do not delete).
  - Stop advancing `memoryCoveredCount`; new folds advance `memoryV2.coveredThroughMessageId` only.
- Paths branch: `structuredClone(session.memoryV2)` (or JSON round-trip) into the new session; repair cursor if branch tip is before covered message (set covered to last message id still present, or null + dirty).

### 7.2 Settings keys (add to `BACKUP_PREFERENCE_KEYS`)

| Key | Purpose |
|-----|---------|
| `memory_model_id` | Dedicated model |
| `memory_temperature` | Sampling |
| `memory_max_tokens` | Sampling |
| `memory_top_p` | Sampling |
| `memory_fold_every` | Cadence |
| `memory_keep_recent` | Live window floor |
| `memory_auto_fold_narrator` | Scene/time-jump trigger |
| `memory_auto_fade_after_folds` | Staleness |
| `memory_canon_token_budget` | Injection cap |
| `memory_episode_token_budget` | Injection cap |
| `memory_behavior_preset` | Preset id |
| `memory_custom_instructions` | Extra system text |
| `memory_lorebook_scans_memory` | Boolean |
| `memory_joiner_onboarding` | `none` \| `public` \| `custom` |
| `rp_style_balance` | Global default: `dialogue_heavy` \| `balanced` \| `descriptive` (Phase 6) |
| `rp_style_strict_anti_ooc` | Global default strict anti-OOC (Phase 6); chat overrides on `ChatSession` |

Legacy `context_auto_summarize` / `context_summarize_every` / `context_summarize_keep_recent` remain as read fallbacks (`getMemorySettings` maps them into `foldEvery` / `keepRecent` when memory keys are unset). Phase 4 removed auto-summarize UX from `/settings/sampling`; controls live on `/settings/memory`.

### 7.3 Backup

- `.anima-backup` (`anima_backup_v1`) already stores document file strings — `memoryV2` rides inside `anima_chats.json` automatically.
- One-way legacy restore: chats without `memoryV2` still load; migration runs on demand / first fold.
- Anima **does not** guarantee the archived Flutter app can re-open post-`memoryV2` backups.

### 7.4 Cloud sync budget

- Worker rejects uploads **> 10 MB** (whole snapshot).
- Compactness rules:
  - Never store raw message transcripts inside Canon/Episodes.
  - Keep **at most one** `lastFoldSnapshot` (plus in-memory undo buffer only if needed).
  - Cap faded/superseded trivia (e.g. drop `faded` facts older than `maxFadedFacts` or not mentioned in `M` folds — configurable default in settings constants). Compact prune may eventually delete ancient faded rows from state; until then they stay for audit. **Default prompt injection never includes `faded` or `superseded`** (§13.2).
  - **Prompt X-Ray:** bounded **in-memory** ring buffer only (default **last 25 turns** per tab/session). **Never** write X-Ray diagnostics to Dexie, `anima_chats.json`, backups, or sync payloads (§19.1).

---

## 8. Pass 1 — Extract

**Service (Phase 2 done):** `memoryExtractService`

### 8.1 Input chunk construction

For messages after `coveredThroughMessageId` up to fold end (excluding `keepRecent` live tail):

1. Include **user / assistant / groupBeat / narrator / director**.
2. Use `messageDisplayText` (active swipe / beat).
3. For assistant lines observed by others in later curate, attach both:
   - `rawText` (speaker-private)
   - `observableText` (`observableRpTextForOthers`)
4. Attach per-message `presentEntityIds` from `PresenceService.inferPresentAt` (resolved to EntityIds).
5. Tag roles explicitly: `Narrator:`, `Director:`, `User:`, `CharacterName:`.

### 8.2 Pass 1 system prompt (template)

```text
You are Anima Memory Extract (Pass 1). Extract structured CLAIMS from a roleplay chat chunk.
Output STRICT JSON only — no markdown fences, no commentary.

Rules:
- Claims are clinical facts, not prose.
- Every claim MUST include knownByCandidate: "public" OR an array of speaker/character names who learned this.
- Internal thoughts / private *monologue* that are not observable MUST NOT be attributed to other people in the room.
- Narrator lines are staging truth; still mark who would know each fact.
- Flag sceneChange=true when location / present cast meaningfully changes.
- Flag timeJump=true when hours/days/weeks/months skip, "later", "the next morning", etc.
- Do not invent facts not supported by the chunk.
- Prefer many small atomic claims over one paragraph.

JSON shape:
{
  "claims": [
    {
      "type": "event|secret|promise|thread|goal|injury|item|relationship|world|rule|other",
      "text": "string",
      "knownByCandidate": "public" | ["Name", "..."],
      "entitiesMentioned": ["Name", "..."],
      "sourceMessageIds": ["msg_..."],
      "observable": true
    }
  ],
  "sceneChange": false,
  "timeJump": false,
  "suggestedNow": {
    "location": "string",
    "timeLabel": "string",
    "presentNames": ["Name", "..."],
    "sceneSummary": "string"
  },
  "episodeTitle": "string",
  "episodeSynopsis": "string"
}
```

### 8.3 Pass 1 user payload shape

```text
Cast alias list:
- user → {{personaName}}
- {{characterId}} → {{name}} (nicknames: ...)
- npc:slug → Temp Name

Current Now checkpoint (may be empty):
...

Chunk (oldest → newest), each line:
[id=msg_..] [role=assistant] [speaker=Mira] [present=user,char_x] text...
```

### 8.4 Failure handling

- Invalid JSON / missing `claims` → fold aborts; cursor unchanged.
- Empty claims with no scene/time jump → still allow Pass 2 to no-op update Now only if Narrator trigger requested it; otherwise skip commit.

---

## 9. Pass 2 — Patch Curate

**Service (Phase 2 done):** `memoryCurateService`

### 9.1 Compact Canon index sent to the model

Send only: `id`, `type`, `text`, `knownBy` (labels OK if also sending id map), `status`, `importance` — not full history dumps.

Also send: recent Episode titles (last ~8), alias map, Pass 1 claims, timeJump/sceneChange flags, custom instructions + preset addendum.

### 9.2 Pass 2 system prompt (template)

```text
You are Anima Memory Curator (Pass 2). You update memory ONLY by emitting JSON patch operations.
NEVER rewrite the full canon list. NEVER output prose.

Allowed ops:
add_fact, update_fact, add_known_by, remove_known_by, set_status,
set_importance, supersede_fact, fade_fact, append_episode, update_now

Rules:
- knownBy on every add_fact is mandatory ("public" or entity IDs from the alias map).
- Merge duplicates; supersede contradictions; resolve/fade completed promises/threads.
- On timeJump=true, re-evaluate injury / short-term promise / active scene tensions
  (resolved | faded | update_fact).
- append_episode when closing a scene stretch; set visibility/presentEntityIds per §9.5.
- update_now to the latest checkpoint.
- Output STRICT JSON: { "ops": [ ... ] }
```

### 9.3 Behavior presets (addenda)

| Preset | Bias |
|--------|------|
| `balanced_chronicle` | Default: keep plot threads + public world; moderate secret retention |
| `strict_intrigue` | Prefer private `knownBy`; keep secrets/promises longer; rarer public promotion |
| `light_adventure` | Prefer locations/items/goals; fade minor social promises faster |

### 9.4 Strict JSON schema (ops array)

Validate in TypeScript with a narrow parser (zod or hand-rolled). Reject unknown `op`. Require `add_fact.fact.knownBy`. Require `append_episode.episode.presentEntityIds` + `visibility`. Require `update_now.now.asOfMessageId`.

### 9.5 Episode visibility tagging (`public` vs `private`) — locked

Episodes are **scene/plot summaries**, not Canon secrets. Visibility controls *who may retrieve the Episode card*, independent of per-fact `knownBy`.

| Tag | When to use | Retrieval effect |
|-----|-------------|------------------|
| **`public`** | Default for open-scene / group-visible beats: Narrator establishes a shared location, whole (or majority) present cast shares the stretch, or the beat is general plot advancement with no intentional privacy | Any speaker may receive it after Invariant 1 (`visibility === 'public'`) — still ranked/budgeted |
| **`private`** | Subset of cast alone / aside / whispered planning / explicitly “nobody else hears”; Pass 1 presence for the stretch is a proper subset of campaign cast **and** the content is not omniscient Narrator world-staging meant for everyone | Only `presentEntityIds` (plus optional `knownByOverride`) — **hard-filter before scoring**. Absent characters never see it even if named in `entities` |

**Pass 2 decision rules (deterministic guidance in the prompt + TS validation):**

1. Always set `presentEntityIds` to who was physically present for the closed stretch (EntityIds).
2. Prefer **`public`** when:
   - Narrator scene-law / group location beat covering the shared camera, OR
   - `presentEntityIds` includes essentially the active party for that stretch, OR
   - No dialogue/action in the stretch is marked private / aside / alone-with.
3. Prefer **`private`** when:
   - Stretch is a side conversation (Alice+Bob while Charlie is elsewhere), OR
   - Explicit privacy cues (“alone”, “privately”, “after the others left”, whispered planning), OR
   - Pass 1 claims in the stretch are overwhelmingly non-public `knownByCandidate` limited to the present subset.
4. **Bias against false private:** if unsure, emit **`public`** with accurate `presentEntityIds`. Hiding a public plot beat as `private` causes worse amnesia than the reverse; Canon `knownBy` still protects secret *facts*.
5. `entities` may mention people talked *about*; that must **not** put them in `presentEntityIds` and must **not** alone force `public`.
6. TS applier: reject `append_episode` missing `visibility` or `presentEntityIds`; if `visibility === 'private'` and `presentEntityIds` is empty, reject.

**Heuristic migration (Phase 1):** seed Episode (if any) defaults to **`visibility: 'public'`** with `presentEntityIds` from Scene “Present:” when parseable (else empty + public). Do **not** mark the whole pre-migration blob `private` — legacy Scene/Ledger lacked reliable scene-privacy tags. Private refinement happens on later folds / Card edits.

---

## 10. Patch applier & rollback

**Service (Phase 2 done):** `memoryCurateService` (applier) + `memoryFoldService` (orchestrate / rollback)

### 10.1 Apply algorithm

1. Snapshot current `{ canon, episodes, now, coveredThroughMessageId, foldCount }` → `lastFoldSnapshot`.
2. Resolve all name tokens in ops through `EntityAliasTable` → EntityIds.
3. **Unknown NPC auto-registration (Phase 2 lock):** If Pass 1/Pass 2 references a valid new named NPC not yet in the alias table, deterministically mint `npc:<slug>` and `upsertEntityLabel` — never drop/reject the fact solely for an unknown name.
4. Apply ops in order; each op must reference existing ids unless `add_fact` / `append_episode`.
5. `add_known_by`: union; if becoming everyone-who-matters is still not `'public'` unless op says so.
6. `remove_known_by`: if empty after remove → reject op or coerce to fade (prefer reject).
7. **`supersede_fact` linkage (Phase 2 lock):** Applier assigns/preserves the replacement fact’s `id`, then writes `status: 'superseded'` + `supersededById` on the old fact so the audit trail stays intact.
8. Run auto-fade: `open` + `importance <= 2` + `foldCount - lastMentionedFold >= autoFadeAfterFolds` + not `userBoosted` → `faded`.
9. Prune oversized faded trivia if over compact cap (`MAX_FADED_SUPERSEDED_FACTS`).
10. Only then set `coveredThroughMessageId` to fold end message id; `foldCount += 1`; clear `dirtySinceMessageId` if dirty ≤ covered.
11. Persist chat atomically.

### 10.2 Manual ops API

- `summarizeNow(chatId)` — force fold (manual).
- `undoLastFold(chatId)` — restore `lastFoldSnapshot`; clear snapshot.
- `rerunLastFold(chatId)` — undo then fold the same range again.
- `migrateLegacyMemory(chatId)` — Phase 1 heuristic (+ optional LLM assist Phase 2).

---

## 11. Narrator scene / time-jump triggers

### 11.1 Detection (TypeScript, deterministic first)

When a new Narrator message is committed, evaluate:

**Scene change** if any:

- `PresenceService.resolveNarratorScene` yields non-empty `departed` or `arriving`, OR
- Location-like cues vs previous `now.location` (regex / keyword heuristics: “meanwhile”, “across town”, “back at”, “cut to”, “elsewhere”), OR
- Pass-1-only confirmation when cadence fold already running.

**Time jump** if narrator text matches (case-insensitive) patterns such as:

- `\b(hours?|days?|weeks?|months?|years?) later\b`
- `\b(the )?next (morning|day|night|week|month)\b`
- `\b(several|many|a few) (hours|days|weeks) later\b`
- `\btime skip\b`, `\bjump cut\b`, `\bmontage\b`
- Explicit clock/calendar advances when prior `now.timeLabel` exists and clearly differs

### 11.2 On trigger

If `memory_auto_fold_narrator` is on:

1. Enqueue background fold with `reason: 'narrator_scene' | 'narrator_time_jump'`.
2. Fold closes prior stretch → `append_episode`, `update_now`, Pass 2 time-sensitive re-evaluation when `timeJump`.

**Narrator jump vs `keepRecent` (Phase 2 lock):** When a Narrator scene-change or time-jump triggers an auto-fold, the fold end is the **Narrator anchor message itself** — not `messages.length - keepRecent`. Pre-jump messages must not be stranded inside the live tail; cadence folds still respect `keepRecent`.

Live chat history still **omits** Narrator/Director cards in favor of Late Law; memory fold input **includes** them.

---

## 12. Background scheduler

**Service (Phase 2 done):** `memorySchedulerService`

| Rule | Detail |
|------|--------|
| Triggers | (a) uncovered message count ≥ `foldEvery` respecting `keepRecent`; (b) Narrator scene/time jump; (c) manual Summarize Now |
| Concurrency | One active fold per `chatId`; coalesce requests |
| Chat switch / delete | Abort or discard result if session gone / id mismatch |
| UX | Non-blocking; no modal; Phase 4 quiet status on Memory control (pulse while folding); error → quiet retry badge only |
| Model | Dedicated memory model + memory sampling (`getMemorySettings`); never block `ChatTurnService` send path |
| Transient `'running'` | Active fold status lives **in RAM only** (`liveFoldStatus` / `subscribeLiveFoldStatus` / scheduler inflight). `chatMemoryStateToJson` never writes `lastRun.state === 'running'`; `FromJson` clears stale `'running'` so reload/sync cannot leave a stuck badge |

`ChatScreen` wires cadence + Narrator + Summarize Now through the scheduler; Phase 4 adds sync divider + live fold pulse + quiet retry. Legacy markdown summarize remains only when both `memoryV2` and legacy `memorySummary` are absent.

---

## 13. Retrieval, ranking & token budgets

**Service (Phase 3):** `memoryPromptService`

### 13.1 Speaker scope

- Canon: include fact if `knownBy === 'public' || knownBy.includes(speakerId)`.
- For Impersonate / player voice: use `'user'` as speakerId.
- Episodes: Invariant 1 hard-filter first (`public` **or** speaker in `presentEntityIds` / `knownByOverride`).

### 13.2 Canon eligibility & ranking (deterministic)

**Default injection eligibility (locked):**

- **Include:** `status === 'open'` or `status === 'resolved'` (resolved still ranks below open).
- **Exclude from default prompt injection:** `status === 'faded'` **or** `status === 'superseded'`.
- Excluded facts **remain stored** in `ChatMemoryState.canon` for Card UI audit/history, Undo snapshots, and supersede chains (`supersededById`). They must **not** appear beside their replacements in the live prompt (prevents stale + updated duplicates).
- Secrets View / All Canon UI may still show faded/superseded when the user toggles “Resolved/Faded” (Phase 5) — that is UI-only, not prompt injection.

Among eligible facts that also pass `knownBy` for the speaker, sort descending by tuple:

1. `userBoosted` (true first)
2. `status === 'open'` before `resolved`
3. `importance` desc
4. `lastMentionedFold` desc
5. entity overlap with speaker + present cast (count)
6. stable `id` asc (tie-break)

Pack until `canonTokenBudget` (estimate ≈ `ceil(chars/4)` like existing services).

### 13.3 Episode selection

1. Hard-filter visibility.
2. Always prefer the latest eligible episode that intersects current scene entities / present cast.
3. Add additional eligible episodes by entity-overlap score until `episodeTokenBudget`.
4. Never inject private Charlie episodes into Charlie’s prompt solely because `entities` mentions Charlie.

### 13.4 Now formatting

```text
[Scene Checkpoint as of earlier beat — superseded by recent messages and Active Scene Law below]
Location: ...
Time: ...
Present: ... (labels from entityLabels)
Summary: ...
```

### 13.5 Voice law

Clinical reference-only. Explicit “Do NOT mimic summary tone” (preserve current intent from `formatFilteredMemoryForPrompt` / `formatMemoryForPrompt`).

### 13.6 Phase 3 edge cases (locked)

| # | Edge case | Lock |
|---|-----------|------|
| **1** | **Strict per-speaker scoping inside group beats** | When assembling a shared group-beat prompt, compute Canon/`knownBy` and Episode visibility **per speaker**, then take the **intersection** (every beat speaker must be eligible). Never union private Alice facts into a prompt that also writes Bob. Joiner boundaries still apply. |
| **2** | **Safe `lorebookScansMemory` haystack** | Extra lore scan text = Now location/time/summary + **public** injectible Canon only. Never private `knownBy` secrets. Soft-capped (`LORE_MEMORY_HAYSTACK_MAX_CHARS`, default 1200) so memory keywords do not over-trigger unrelated lore. |
| **3** | **Mid-chat joiner (`castJoinedAt`) isolation** | Characters added mid-chat do **not** gain pre-join private Canon or private Episodes solely by joining. `joinerOnboarding: none \| public \| custom` — `public`/`custom` force public-only Living Memory + onboarding notice; legacy markdown path uses `joinedAtMessageCount` to keep public-label bullets only (B5). |
| **4** | **Protected `Now` checkpoint formatting** | `Now` is formatted **outside** `canonTokenBudget` / `episodeTokenBudget`. A tight Canon or Episode budget must never starve the subordinate checkpoint header/block. |

**Service (Phase 3 done):** `memoryPromptService` (`buildLivingMemoryPrompt`, `buildJoinerOnboardingBlock`, `buildLoreMemoryHaystack`, `filterSpeakersByPresence`).

---

## 14. Prompt assembly order & precedence

### 14.1 `ChatTurnService.buildApiMessages` order (Phase 3 done)

1. **System** — `PromptBuilder.buildSystemPrompt` (card, persona, knowledge boundary, **static lore** as world-info reference) + Living Memory precedence sentence when lore matched and `memoryV2` active
2. **Living Memory block** — Now + scoped Canon + scoped Episodes (`memoryPromptService`), with explicit precedence note that living facts override contradictory lore
3. **Catch-up / joiner onboarding** — `knownBy`-aware (`buildJoinerOnboardingBlock` / short join notice); raw `buildCatchUpBlock` only when `memoryV2` absent
4. **Live history** — `selectHistory` by message-ID coverage (`coveredThroughMessageId`) + token budget; presence filter (or `filterHistoryForSpeakers` for group beats); Narrator/Director omitted here
5. **Nudges** — continue / impersonate / greeting
6. **Post-history** — global + card + AuthorsNote/moods + style rules
7. **Late law** — Active Narrator Scene Law (+ group presence deltas) → Director → Character/Player guides

### 14.2 Precedence sentence (inject near memory + lore)

```text
Authority order: (1) Live messages & Active Narrator Scene Law,
(2) Living Memory facts below, (3) Static World Info in the system prompt.
If World Info conflicts with Living Memory, Living Memory wins for this playthrough.
```

### 14.3 Legacy fallback

If `memoryV2` absent / empty and `memorySummary` present → keep Phase-0-era filtered markdown memory block until migration.

---

## 15. Adjacent engine alignment

### 15.1 Mid-chat joiner (`castJoinedAt`) — Phase 3 done

- Keep storing join index **or** migrate to join `messageId` in Phase 1 utilities (prefer deriving from index→id at migration time).
- Replace `buildCatchUpBlock` default with onboarding pack:
  - `none` — presence filter only
  - `public` — inject public Canon (+ public Episodes titles) known as of join
  - `custom` — v1 aliases to public (+ short join notice when Living Memory already injected)
- Fix **B5**: legacy `filterMemoryForCharacter` now honors `joinedAtMessageCount` (public-label only); Living Memory uses `knownBy` + joiner force-public (§13.6 #3).

### 15.2 Group replies & presence — Phase 3 done

- Before group react, `ChatScreen` filters proposed speakers to `sceneSnapshot.present` via `filterSpeakersByPresence`, unless the user explicitly overrides with `speakerIds`.
- Build history with union visibility across beat speakers (`filterHistoryForSpeakers` / `groupBeatSpeakers`) rather than only `speakers[0]`.
- Memory block for beats: **intersection** of per-speaker eligibility (Invariant 1/3 + §13.6 #1) — never leak private facts to unauthorized beat co-speakers.

### 15.3 Lorebook — Phase 3 done

- Remains in system prompt but loses conflicts per precedence law (`LIVING_MEMORY_PRECEDENCE`).
- If `lorebookScansMemory`: append compact Now + public Canon into lore **scan haystack only** via `extraScanHaystack` / `buildLoreMemoryHaystack` (§13.6 #2).

### 15.4 Roadway / Paths — Phase 3 disposition locked (no-op)

- **No memory integration** (see §5.3). Phase 3 only documents this; `RoadwayService` code comment restates the lock.
- Do **not** feed Canon / Episodes / Now / fold extract. Do **not** deprecate Paths brainstorming in this overhaul.
- Paths **branch** must deep-clone `memoryV2` (Invariant 5) — already Phase 1.

### 15.5 Swipes / edits / deletes

- Fold + extract use active swipe text.
- Edit/delete of message id ≤ covered → set `dirtySinceMessageId` (UI quiet dot); do not auto-corrupt canon.

---

## 16. `/settings/memory` hub

**Phase 4 done** — route `/settings/memory` (`MemorySettingsScreen`; link from `/settings` AI section + Sampling “Memory engine →”). Mirror `/settings/character-builds` sticky header / Save patterns. Persist via `getMemorySettings` / `saveMemorySettings` + `MEMORY_SETTING_KEYS` (already on `BACKUP_PREFERENCE_KEYS`).

### Controls

- Memory model (Browse Models reuse via `TextModelBrowseSheet`)
- Temperature / max_tokens / top_p
- `foldEvery`, `keepRecent`
- Auto-fold on Narrator scene/time jump
- Auto-fade after N folds
- Canon token budget / Episode token budget
- Behavior preset (`applyMemoryBehaviorPreset` — see Phase 4 locks below)
- Custom instructions + Reset defaults
- Lorebook scans memory toggle
- Joiner onboarding mode

### Sampling screen cleanup

- Legacy auto-summarize controls removed from `/settings/sampling`.
- Single navigation link: “Memory engine →”.
- Legacy `context_summarize_*` keys still round-trip on save for first-read fallback into memory settings.

### Chat indicators (zero toast spam)

- Inline divider at covered message: `— Memory synced up to here —` (`resolveMemorySyncDividerMessageId`)
- Passive pulsing affordance on Memory control (header ⋮) while folding — **live RAM only**
- Quiet clickable error/retry on failure only (`memoryV2.lastRun.state === 'error'`)

### Phase 4 locks (must keep)

| # | Detail | Lock |
|---|--------|------|
| **1** | **Live vs persisted fold status** | Active “folding” indicators are driven **only** from in-memory scheduler / `getLiveFoldStatus` / `subscribeLiveFoldStatus`. Never treat a persisted `lastRun.state === 'running'` as live (ToJson omits it; FromJson clears it). Quiet retry badge only when `lastRun.state === 'error'`. |
| **2** | **Non-destructive preset selection** | Applying `balanced_chronicle` / `strict_intrigue` / `light_adventure` updates preset-driven defaults/guidance (`behaviorPreset`, fade cadence, etc.) **without** clobbering `memoryModelId`. Only **Reset to defaults** restores `DEFAULT_MEMORY_SETTINGS` including clearing the model. |
| **3** | **Resilient sync divider** | If `coveredThroughMessageId` is absent from `messages` (delete/rewind), `resolveMemorySyncDividerMessageId` places the divider on the latest surviving message with id timestamp ≤ the covered tip, or **omits** it cleanly — never throws. |

---


## 17. Memory Card UI

**Phase 5 done** — `MemoryCardSheet` + `memoryCardService` replace the raw markdown Memory sheet in `ChatScreen`.

### Header actions

- Summarize Now → `memorySchedulerService.summarizeNow`
- Undo Last Fold (disabled without `lastFoldSnapshot`) → `memoryFoldService.undoLastFold`
- Re-run Last Fold → `memoryFoldService.rerunLastFold`
- Migrate Legacy Memory banner (only if legacy summary present and no/empty `memoryV2`) → `memoryFoldService.migrateLegacyMemory`

### Sections

1. **Now Card** — editable location, time, present chips, summary  
2. **Open Threads & Promises** — `promise` / `thread` / `goal` + Resolve/Fade + star importance  
3. **Secrets** — non-public `knownBy` chips; add/remove entities; promote to public  
4. **All Canon** — cast filter chips; type badge; inline edit; boost; status; `+ Add Fact`  
5. **Episodes Timeline** — title, synopsis, entity/visibility chips, jump to message span  

Routine toggles: optimistic inline state — **no** snackbars / toast spam (Phase 4 quiet indicators stay).

### Phase 5 UI/state locks (must keep)

| # | Edge case | Lock |
|---|-----------|------|
| **1** | **No empty `knownBy` via chip removal** | In Secrets / All Canon editors, never remove the last remaining `EntityId` from a private fact’s `knownBy` (`canRemoveKnownByEntity` / `removeKnownByEntity` → `last_known_by`). Require promote to `'public'`, add another entity first, or fade/resolve the fact. |
| **2** | **Manual edit `entityLabels` & state init** | `+ Add Fact`, Now edits, and cast/NPC chip additions call `ensureMemoryStateForManualEdit` / `ensureSeedMemoryState` when `memoryV2` is absent, then `upsertEntityLabel` for every touched id (closes §6.1 / B14 for manual Card edits). |
| **3** | **In-flight background fold race** | When `getLiveFoldStatus(chatId) != null` (or scheduler `isFolding`), disable mutating Card controls and show a quiet inline note (“Fold in progress — card edits pause…”). On fold commit, reload latest session via `subscribeLiveFoldStatus` so manual edits cannot be overwritten by a stale in-flight fold. |
| **4** | **Unmigrated legacy chat fallback** | Opening the Memory drawer on a chat with `memorySummary` and absent/empty `memoryV2` shows the **Migrate Legacy Memory** banner prominently plus a **read-only** view of the legacy summary until migrated. Living Memory sections appear only after migration (or on chats that already have `memoryV2`). |

---

## 18. Legacy migration

**Service (Phase 1):** `memoryMigrationService`

### Heuristic parse (`memorySummary` → seed `memoryV2`)

1. `parseMemorySummary` → Scene + Ledger facts.
2. Scene Location/Present/Time → `NowCheckpoint` (present names → EntityIds via alias table; unresolved → `npc:` + label).
3. Ledger lines → `CanonFact`:
   - Map labels (Secret/Event/Promise/…) → `type`
   - Parse `(known by …)` / `(witnesses: …)` / `(X only)` → `knownBy`
   - Untagged public labels (Location/Item/World/…) → `'public'`
   - Untagged private-ish labels without witnesses → `knownBy: ['user']` **or** omit from injection until user edits (prefer conservative: do not mark public)
   - `[pin]` → `userBoosted: true`, `importance: 5`
4. Optional single seed Episode: “Pre-migration history” spanning message[0] … covered message id (if resolvable from legacy index). Default **`visibility: 'public'`** per §9.5; `presentEntityIds` from Scene Present when parseable; upsert all resolved names into `entityLabels` (§6.1).
5. Upsert `'user'` + every cast/NPC id touched during parse into `entityLabels` before save.
6. Set `migratedFromLegacyAt`; **retain** original `memorySummary` string.

### LLM-assisted upgrade

Optional Pass-1-like cleanup on legacy blob during Phase 2 `migrateLegacyMemory` — still non-destructive to the raw string.

---

## 19. Phase 6 — Prompt X-Ray & RP style

**Phase 6 done** — `promptXrayService`, `rpStyleService`, `workshopMemorySeed`; ChatTurn X-Ray drafts; message menu **Inspect prompt**; Global prompts RP defaults + stack summary; Manage cast chat overrides; Play-this-world Canon seed opt-in.

### 19.1 Prompt X-Ray (“What the AI saw”)

**Storage (locked):** diagnostics live in a **bounded in-memory ring buffer only** — default **last 25 turns** per browser tab/session (`PROMPT_XRAY_RING_MAX = 25` in `promptXrayService`).  

| Allowed | Forbidden |
|---------|-----------|
| Process RAM / module-level Map keyed by `chatId` | Dexie `kv` / `documents` / `blobs` |
| Dropped on refresh / new tab (acceptable) | Fields on `ChatSession` / `memoryV2` |
| | `.anima-backup`, cloud sync snapshot, R2 |

When the buffer exceeds 25, drop the oldest entries. Clearing a chat or navigating away may wipe that chat’s buffer.

Per generated AI reply, append one ring entry:

- Speaker id + persona
- Triggered lore (keyword, tokens, dropped-by-budget list)
- Injected Now / Canon (with knownBy reason) / Episodes + withheld counts (including counts excluded for `faded`/`superseded` / knownBy / budget)
- Active Scene Law / Director / Authors Note / Moods
- Per-section token breakdown vs context limit

UI: message menu → Inspect prompt. **Never persisted; never synced.**

### 19.2 RP style consolidation

- Deduplicate competing RULE/LAW blocks across Global Prompts, AuthorsNoteComposer, Scene Moods, PromptBuilder, NarratorService via `mergePostHistoryParts` / `dedupeCompetingStyleBlocks` (last/canonical style header wins; Scene Law untouched).
- Chat-overridable style controls (serialized on `ChatSession`):
  - Dialogue vs Narration balance (`dialogue_heavy` | `balanced` | `descriptive`)
  - Strict anti-OOC toggle
- Global defaults: `rp_style_balance` / `rp_style_strict_anti_ooc` on `BACKUP_PREFERENCE_KEYS`.
- Plain-English prompt stack summary on Global chat prompts settings.

### 19.3 Optional Workshop → Canon seed (6b)

When “Play this world” starts a chat, opt-in toggle seeds public Canon + opening Now from `worldSummary` / cast setup (`seedMemoryFromWorkshop`). Always `upsertEntityLabel` for `'user'` + seeded cast so Card chips render on turn 1.

### 19.4 Phase 6 locks (must keep)

| # | Detail | Lock |
|---|--------|------|
| **1** | **Prompt X-Ray ring + group-beat fidelity** | `PROMPT_XRAY_RING_MAX = 25` in process RAM only — never Dexie / `anima_chats.json` / backup / sync. Group-beat turns record accurate per-speaker / intersection injection counts and withheld-fact reasons (`withheldKnownBy`, visibility, faded/superseded, budget + `intersectionSpeakerIds`). |
| **2** | **Serializable per-chat RP style overrides** | Chat-level `rpStyleBalance` (`dialogue_heavy` \| `balanced` \| `descriptive`) and `rpStyleStrictAntiOoc` serialize in `chatSessionToJson` / `FromJson` (avoid B14-style reload loss). Global defaults live in `BACKUP_PREFERENCE_KEYS` (`rp_style_*`). |
| **3** | **Dedupe without breaking authority order** | When deduplicating competing `RULE` / `LAW` style blocks across `PromptBuilder`, Authors Note / moods, and global post-history, preserve Phase 3 precedence (**Live Messages & Active Narrator Scene Law > Living Memory > Static Lorebook**). Never strip Scene Law. Keep style instructions concise in post-history (`buildRpStylePostHistoryBlock`). |
| **4** | **Workshop → Canon seed `entityLabels`** | On opt-in Play-this-world seed, call `upsertEntityLabel` for `'user'` and all seeded cast entities immediately so Memory Card chips render cleanly on turn 1. |

---

## 20. Test matrix

| Phase | Must cover |
|-------|------------|
| **1** | Schema validation; message-ID cursor (delete/swipe/empty); Paths branch isolation; legacy `.anima-backup` import; non-destructive migration; backup/sync `memoryV2` compact; `entityLabels` survives reload without overrides (B14); seed Episode defaults `public` |
| **2** | JSON failure leaves cursor unchanged; patch ops; internal-thought isolation; Narrator time-skip decay; alias→id; Undo/Re-run; concurrent fold lock — **covered in `memory.phase2.test.ts`** |
| **3** | Alice/Bob private Canon+Episode never leak to Charlie; public Episodes still inject for absent-but-eligible speakers; `faded`/`superseded` excluded from prompts while kept in state; lore vs canon precedence; token budgets; joiner onboarding; absent group-react exclusion; live-window bugs B1–B8 regression; group-beat intersection; Now protected from budget starve — **covered in `memory.phase3.test.ts`** |
| **4** | Settings persistence + backup keys; presets; route; divider by message id — **covered in `memory.phase4.test.ts`** |
| **5** | Card filters, knownBy chips, status/importance, Undo/Re-run wiring, migrate banner — **covered in `memory.phase5.test.ts`** |
| **6** | X-Ray accuracy; ring buffer caps at 25 and never hits Dexie/sync; dedupe snapshots; style presets; optional workshop seed — **covered in `memory.phase6.test.ts`** |

Baseline at Phase 0 start: **151** Vitest tests. After Phase 1: **170**. After Phase 2: **187**. After Phase 3: **213**. After Phase 4: **224**. After Phase 5: **237**. After Phase 6: **254**. Current suite after later orphan cleanup: **251**. Each phase must keep prior green (`npm test` && `npm run build`).

---

## 21. Phased roadmap checklist

| Phase | Goal | Status |
|-------|------|--------|
| **0** | Audit + this spec + living doc links + edge-case polish (`entityLabels`, Episode visibility, superseded exclusion, X-Ray ring) + commit/push | **Done** (2026-12-07) |
| **1** | Types, persistence, ID cursors, Paths clone, legacy migration | **Done** (2026-12-07) |
| **2** | Extract + patch curate + scheduler + rollback | **Done** (2026-12-07) |
| **3** | Prompt injection + adjacent engines + Roadway no-op disposition | **Done** (2026-12-07) |
| **4** | `/settings/memory` + quiet indicators | **Done** (2026-12-07) |
| **5** | Memory Card UI | **Done** (2026-12-07) |
| **6** | Prompt X-Ray + RP style (+ optional 6b workshop seed) | **Done** (2026-12-07) |

### Agent protocol (every phase)

1. Single-phase scope lock  
2. Read this doc + `AGENTS.md` + `PROJECT_REFERENCE.md` before `src/` edits  
3. Verify: `npm test` && `npm run build`  
4. Update living docs  
5. Commit & push  
6. Emit next-phase handoff prompt  

---

## Appendix A — Current vs target memory fields

| Current | Target |
|---------|--------|
| `memorySummary: string` (Scene/Ledger markdown) | Retained read-only after migration |
| `memoryCoveredCount: number` (index) | Replaced by `memoryV2.coveredThroughMessageId` |
| `[pin]` lines | `userBoosted` + high importance Canon |
| Presence name filters on markdown | `knownBy` EntityIds + Episode visibility |
| Auto-summarize on Sampling | `/settings/memory` dedicated engine |

## Appendix B — File ownership (planned)

| Module | Phase |
|--------|-------|
| `src/models/memoryV2.ts` | 1 (done) |
| `src/services/memoryCursor.ts` | 1 (done) |
| `src/services/memoryMigrationService.ts` | 1 (done) |
| `src/services/memoryExtractService.ts` | 2 (done) |
| `src/services/memoryCurateService.ts` | 2 (done) |
| `src/services/memoryFoldService.ts` | 2 (done) |
| `src/services/memorySchedulerService.ts` | 2 (done) |
| `src/services/memoryPromptService.ts` | 3 (done) |
| `src/screens/MemorySettingsScreen.tsx` | 4 (done) |
| `resolveMemorySyncDividerMessageId` / `applyMemoryBehaviorPreset` / `subscribeLiveFoldStatus` | 4 (done) |
| `MemoryCardSheet` / `memoryCardService` | 5 (done) |
| `promptXrayService` / `rpStyleService` / `workshopMemorySeed` | 6 (done) |

## Appendix C — Audit quick reference (Roadway)

**RoadwayService = Paths brainstorming only. Decoupled. Keep. Do not feed Canon/Episodes. Do not use `anima_roadway_cache.json` for Living Memory.**
