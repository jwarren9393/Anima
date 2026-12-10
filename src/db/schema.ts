/**
 * Dexie / IndexedDB schema for Anima library files
 * (PROJECT_REFERENCE.md §7–8). Document JSON stays as raw strings so
 * `.anima-backup` (`anima_backup_v1`) import/export stays format-compatible,
 * including one-way restore of legacy backups.
 */

export const DOCUMENT_FILE_NAMES = [
  'anima_characters.json',
  'anima_chats.json',
  'anima_personas.json',
  'anima_character_categories.json',
  'anima_lorebooks.json',
  'anima_world_workshops.json',
  'anima_composer_drafts.json',
  'anima_roadway_cache.json',
  'anima_settings.json',
  'anima_active_persona_id.txt',
] as const

export type DocumentFileName = (typeof DOCUMENT_FILE_NAMES)[number]

/** Preference keys included in a full-app backup (never the API key). */
export const BACKUP_PREFERENCE_KEYS = [
  'nanogpt_model',
  'nanogpt_image_model',
  'selected_character_id',
  'persona_user_name',
  'persona_description',
  'sampling_temperature',
  'sampling_top_p',
  'sampling_max_tokens',
  'sampling_frequency_penalty',
  'sampling_presence_penalty',
  'sampling_repetition_penalty',
  'nanogpt_use_subscription',
  'avatar_shape',
  'avatar_size',
  'avatar_scale',
  'ui_style_json',
  'lore_scan_depth',
  'lore_token_budget',
  'lore_recursive_scanning',
  'persona_avatar_file',
  'collaborator_guidance_note',
  'composer_format_guidance_note',
  'roadway_guidance_note',
  'narrator_guidance_note',
  'composer_enter_to_send',
  'composer_auto_wrap_dialogue_on_send',
  'character_build_use_main_model',
  'character_build_model_id',
  'character_build_max_tokens',
  'character_build_temperature',
  'character_build_top_p',
  'character_build_prompt_note',
  'character_build_persona_prompt_note',
  'creation_center_use_main_model',
  'creation_center_model_id',
  'creation_center_temperature',
  'creation_center_top_p',
  'creation_center_max_tokens',
  'creation_center_frequency_penalty',
  'creation_center_presence_penalty',
  'creation_center_context_token_budget',
  'creation_center_inject_world_summary',
  'creation_center_auto_update_world_summary',
  'creation_center_reply_length',
  'global_chat_system_prompt',
  'global_chat_post_history',
  'context_history_token_budget',
  'context_auto_summarize',
  'context_summarize_every',
  'context_summarize_keep_recent',
  'nanogpt_favorite_models',
  // Living Memory engine (§7.2) — UI lands in Phase 4
  'memory_model_id',
  'memory_temperature',
  'memory_max_tokens',
  'memory_top_p',
  'memory_fold_every',
  'memory_keep_recent',
  'memory_auto_fold_narrator',
  'memory_auto_fade_after_folds',
  'memory_canon_token_budget',
  'memory_episode_token_budget',
  'memory_behavior_preset',
  'memory_custom_instructions',
  'memory_lorebook_scans_memory',
  'memory_joiner_onboarding',
  // RP style defaults (§19.2) — chat overrides live on ChatSession JSON
  'rp_style_balance',
  'rp_style_strict_anti_ooc',
] as const

/** Old Living World keys — accepted on restore, then ignored. */
export const LEGACY_IGNORED_PREFERENCE_KEYS = new Set([
  'living_world_update_policy',
  'living_world_resolve_before_narrate',
  'living_world_tick_trigger',
  'living_world_tick_every_n',
  'living_world_tick_max_people',
  'living_world_tick_max_ops',
  'living_world_tick_radius_hops',
])

export const ACTIVE_PERSONA_ID_KEY = 'active_persona_id'
export const BACKUP_FORMAT_ID = 'anima_backup_v1'
export const BACKUP_FILE_EXTENSION = 'anima-backup'

export const MAX_AVATAR_BYTES = 8 * 1024 * 1024
export const MAX_AVATAR_COUNT = 200
export const MAX_JSON_FILE_BYTES = 40 * 1024 * 1024

export type KvRow = {
  key: string
  value: string
}

export type DocumentRow = {
  name: DocumentFileName | string
  content: string
  updatedAt: number
}

export type BlobKind = 'avatar' | 'chatBackground'

export type BlobRow = {
  /** `${kind}:${fileName}` */
  id: string
  kind: BlobKind
  fileName: string
  mimeType: string
  blob: Blob
  updatedAt: number
}

export function blobRowId(kind: BlobKind, fileName: string): string {
  return `${kind}:${fileName}`
}

export function isSafeImageFileName(name: string): boolean {
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
    return false
  }
  return /\.(png|jpe?g|webp|gif)$/i.test(name)
}

export function mimeFromFileName(name: string): string {
  const lower = name.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  return 'application/octet-stream'
}

/** Soft-deleted library items (local Archive / recycle bin). Never cloud-synced. */
export type TrashKind =
  | 'chat'
  | 'message'
  | 'character'
  | 'persona'
  | 'lorebook'
  | 'workshop'

export const TRASH_KINDS: TrashKind[] = [
  'chat',
  'message',
  'character',
  'persona',
  'lorebook',
  'workshop',
]

export type TrashItem = {
  id: string
  kind: TrashKind
  deletedAt: number
  title: string
  preview?: string
  /** JSON snapshot of the deleted entity (+ minimal restore context). */
  payload: string
}

export function isTrashKind(value: unknown): value is TrashKind {
  return (
    typeof value === 'string' &&
    (TRASH_KINDS as readonly string[]).includes(value)
  )
}
