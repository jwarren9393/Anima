import { Link, useLocation } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { readReturnTo, settingsNavState } from '../utils/settingsNav'

/** Library lives in IndexedDB in this browser. */
export function DataFolderScreen() {
  const location = useLocation()
  const navState = settingsNavState(readReturnTo(location.state, '/'))

  return (
    <div className="space-y-5 pb-24">
      <StickyPageHeader>
        <header className="flex items-center gap-2">
          <SettingsBackLink />
          <h1 className="text-xl font-semibold text-anima-text">Data folder</h1>
        </header>
      </StickyPageHeader>

      <h2 className="text-sm font-semibold text-anima-text">Library location</h2>
      <p className="text-xs leading-relaxed text-anima-muted">
        Anima keeps chats, characters, personas, lore, settings, and avatars
        inside{' '}
        <span className="text-anima-text">this browser&apos;s IndexedDB</span>{' '}
        database named <span className="text-anima-text">anima_pwa</span>.
      </p>
      <p className="rounded-xl border border-anima-border bg-anima-surface/60 px-3 py-3 font-mono text-xs text-anima-text">
        IndexedDB → anima_pwa
      </p>
      <p className="text-xs text-anima-muted">
        Clearing site data for this origin wipes the library. Your NanoGPT API
        key is stored here too (never inside a backup file).
      </p>

      <h2 className="text-sm font-semibold text-anima-text">Move / back up</h2>
      <p className="text-xs leading-relaxed text-anima-muted">
        There is no folder picker in the browser. Use{' '}
        <Link
          to="/settings/backup"
          state={navState}
          className="text-anima-gold underline"
        >
          Backup &amp; restore
        </Link>{' '}
        to download a <span className="text-anima-text">.anima-backup</span>{' '}
        file, move it yourself, then restore on another device or browser.
      </p>
      <Link
        to="/settings/backup"
        state={navState}
        className="flex w-full items-center justify-center rounded-xl bg-anima-gold py-3 text-sm font-semibold text-black"
      >
        Open Backup &amp; restore
      </Link>
    </div>
  )
}
