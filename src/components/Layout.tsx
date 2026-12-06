import { Outlet, useLocation } from 'react-router-dom'

/** Minimal chrome shell — each screen owns its Flutter-style header. */
export function Layout() {
  const { pathname } = useLocation()
  const chatFullBleed = pathname.startsWith('/chat/')

  return (
    <div
      className={
        chatFullBleed
          ? 'mx-auto flex min-h-screen max-w-3xl flex-col'
          : 'mx-auto flex min-h-screen max-w-3xl flex-col px-4 pb-10 pt-4'
      }
    >
      <main className="flex min-h-0 flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  )
}
