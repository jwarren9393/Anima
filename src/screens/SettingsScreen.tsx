import { useLocation } from 'react-router-dom'
import {
  BookOpen,
  Brain,
  Cloud,
  FileText,
  FolderOpen,
  Globe,
  Landmark,
  Link2,
  Paintbrush,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { useEffect, useState } from 'react'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { SettingsSection, SettingsTile } from '../components/SettingsTile'
import { UiIcon } from '../components/UiIcon'
import { settingsService } from '../services/settingsService'
import { readReturnTo, settingsNavState } from '../utils/settingsNav'

/** Settings hub shell — no Living Worlds. */
export function SettingsScreen() {
  const location = useLocation()
  const returnTo = readReturnTo(location.state, '/')
  const navState = settingsNavState(returnTo)
  const [model, setModel] = useState('…')

  useEffect(() => {
    void settingsService.getModel().then(setModel)
  }, [])

  return (
    <div className="space-y-3 pb-8">
      <StickyPageHeader>
        <header className="mb-2 flex items-center gap-2">
          <SettingsBackLink fallback="/" />
          <h1 className="text-xl font-semibold text-anima-text">Settings</h1>
        </header>
      </StickyPageHeader>

      <div className="overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/80">
        <SettingsTile
          to="/settings/api"
          state={navState}
          icon={<UiIcon icon={Link2} />}
          title="API & connection"
          subtitle={`Model: ${model}`}
        />
      </div>

      <SettingsSection title="World">
        <SettingsTile
          to="/settings/personas"
          state={navState}
          icon={<UiIcon icon={User} />}
          title="Personas"
        />
        <SettingsTile
          to="/settings/characters"
          state={navState}
          icon={<UiIcon icon={Users} />}
          title="Characters"
        />
        <SettingsTile
          to="/settings/lore"
          state={navState}
          icon={<UiIcon icon={BookOpen} />}
          title="World Info & lore"
        />
        <SettingsTile
          to="/settings/creation-center"
          state={navState}
          icon={<UiIcon icon={Globe} />}
          title="Creation Center"
          subtitle="Workshop list"
        />
      </SettingsSection>

      <SettingsSection title="AI">
        <SettingsTile
          to="/settings/sampling"
          state={navState}
          icon={<UiIcon icon={SlidersHorizontal} />}
          title="Generation parameters"
        />
        <SettingsTile
          to="/settings/global-prompts"
          state={navState}
          icon={<UiIcon icon={FileText} />}
          title="Global chat prompts"
        />
        <SettingsTile
          to="/settings/creation-center/ai"
          state={navState}
          icon={<UiIcon icon={Sparkles} />}
          title="Creation Center AI"
          subtitle="Workshop model, sampling, reply length, World Summary inject"
        />
        <SettingsTile
          to="/settings/collaborator"
          state={navState}
          icon={<UiIcon icon={Sparkles} />}
          title="AI collaborator"
          subtitle="Field wands, Paths, Narrator"
        />
        <SettingsTile
          to="/settings/character-builds"
          state={navState}
          icon={<UiIcon icon={Landmark} />}
          title="Character & persona builds"
          subtitle="Model, sampling, and prompts for full card JSON"
        />
        <SettingsTile
          to="/settings/memory"
          state={navState}
          icon={<UiIcon icon={Brain} />}
          title="Memory engine"
          subtitle="Living Memory model, cadence, budgets, joiners"
        />
      </SettingsSection>

      <SettingsSection title="App">
        <SettingsTile
          to="/settings/data-folder"
          state={navState}
          icon={<UiIcon icon={FolderOpen} />}
          title="Data folder"
          subtitle="IndexedDB in this browser (no folder picker)"
        />
        <SettingsTile
          to="/settings/archive"
          state={navState}
          icon={<UiIcon icon={Trash2} />}
          title="Archive"
          subtitle="Restore or permanently delete soft-deleted items"
        />
        <SettingsTile
          to="/settings/appearance"
          state={navState}
          icon={<UiIcon icon={Paintbrush} />}
          title="Appearance"
        />
        <SettingsTile
          to="/settings/backup"
          state={navState}
          icon={<UiIcon icon={Upload} />}
          title="Backup & restore"
          subtitle="Local .anima-backup file"
        />
        <SettingsTile
          to="/settings/cloud-sync"
          state={navState}
          icon={<UiIcon icon={Cloud} />}
          title="Cloud sync"
          subtitle="Optional — your Cloudflare Worker + R2"
        />
      </SettingsSection>

      <p className="px-1 pt-4 text-xs text-anima-muted">
        NanoGPT key is stored in IndexedDB on this device. Backups never include
        the key; cloud sync never includes the key, Archive, avatars, or chat
        backgrounds.
      </p>
    </div>
  )
}
