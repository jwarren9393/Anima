import { useLocation, useNavigate } from 'react-router-dom'
import { readReturnTo } from '../utils/settingsNav'

/** Back control that honors mid-chat / mid-workshop `returnTo` location state. */
export function SettingsBackLink({
  fallback = '/settings',
  className = 'rounded-full p-2 text-anima-gold hover:bg-anima-gold/10',
}: {
  fallback?: string
  className?: string
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = readReturnTo(location.state, fallback)

  return (
    <button
      type="button"
      className={className}
      aria-label="Back"
      onClick={() => navigate(returnTo)}
    >
      ←
    </button>
  )
}
