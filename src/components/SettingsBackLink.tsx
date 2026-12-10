import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { popBackNav } from '../utils/settingsNav'
import { UiIcon } from './UiIcon'

/** Back control that honors mid-chat / mid-workshop `returnTo` / `returnStack` without stacking history. */
export function SettingsBackLink({
  fallback = '/settings',
  className = 'rounded-full p-2 text-anima-gold hover:bg-anima-gold/10',
}: {
  fallback?: string
  className?: string
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const { to, state } = popBackNav(location.state, fallback)

  return (
    <button
      type="button"
      className={className}
      aria-label="Back"
      onClick={() => navigate(to, { replace: true, state })}
    >
      <UiIcon icon={ArrowLeft} size={18} />
    </button>
  )
}
