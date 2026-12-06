import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { SettingsSection, SettingsTile } from '../components/SettingsTile'
import { settingsService } from '../services/settingsService'

/** Settings hub shell — build 83 parity, no Living Worlds. */
export function SettingsScreen() {
  const [model, setModel] = useState('…')

  useEffect(() => {
    void settingsService.getModel().then(setModel)
  }, [])

  return (
    <div className="space-y-3 pb-8">
      <header className="mb-2 flex items-center gap-2">
        <Link
          to="/"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <h1 className="text-xl font-semibold text-anima-text">Settings</h1>
      </header>

      <div className="overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/80">
        <SettingsTile
          to="/settings/api"
          icon="🔗"
          title="API & connection"
          subtitle={`Model: ${model}`}
        />
      </div>

      <SettingsSection title="World">
        <SettingsTile to="/settings/personas" icon="👤" title="Personas" />
        <SettingsTile to="/settings/characters" icon="👥" title="Characters" />
        <SettingsTile
          to="/settings/lore"
          icon="📖"
          title="World Info & lore"
        />
        <SettingsTile
          to="/settings/creation-center"
          icon="🌐"
          title="Creation Center"
        />
      </SettingsSection>

      <SettingsSection title="AI">
        <SettingsTile
          to="/settings/sampling"
          icon="🎚"
          title="Generation parameters"
        />
        <SettingsTile
          to="/settings/global-prompts"
          icon="📄"
          title="Global chat prompts"
        />
        <SettingsTile
          to="/settings/collaborator"
          icon="✨"
          title="AI collaborator"
          subtitle="Field wands, Creation Center chat, Paths, Narrator"
        />
        <SettingsTile
          to="/settings/character-builds"
          icon="🏛"
          title="Character & persona builds"
          subtitle="Model, sampling, and prompts for full card JSON"
        />
      </SettingsSection>

      <SettingsSection title="App">
        <SettingsTile
          to="/settings/data-folder"
          icon="📁"
          title="Data folder"
          subtitle="IndexedDB in this browser (no folder picker)"
        />
        <SettingsTile
          to="/settings/appearance"
          icon="🎨"
          title="Appearance"
        />
        <SettingsTile
          to="/settings/backup"
          icon="⬆"
          title="Backup & restore"
          subtitle="Local .anima-backup file"
        />
        <SettingsTile
          to="/settings/cloud-sync"
          icon="☁"
          title="Cloud sync"
          subtitle="Optional — your Cloudflare Worker + R2"
        />
        <SettingsTile
          to="/stream-test"
          icon="⚡"
          title="Stream test"
          subtitle="Phase 1 diagnostic"
        />
      </SettingsSection>

      <p className="px-1 pt-4 text-xs text-anima-muted">
        NanoGPT key is stored in IndexedDB on this device. Backups and cloud sync
        never include the key, avatars, or chat backgrounds.
      </p>
    </div>
  )
}
