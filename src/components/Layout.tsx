import { Outlet, useLocation } from 'react-router-dom'

/** Minimal chrome shell — each screen owns its Flutter-style header. */
export function Layout() {
  const { pathname } = useLocation()
  // Chat + Creation Center workshop: fill the viewport; headers stay fixed.
  const fullBleed =
    pathname.startsWith('/chat/') ||
    /^\/settings\/creation-center\/[^/]+/.test(pathname)

  return (
    <div
      className={
        fullBleed
          ? 'mx-auto flex h-[100dvh] max-h-[100dvh] max-w-3xl flex-col overflow-hidden'
          : 'mx-auto flex min-h-screen max-w-3xl flex-col px-4 pb-10 pt-4'
      }
    >
      <main
        className={
          fullBleed
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'flex min-h-0 flex-1 flex-col'
        }
      >
        <Outlet />
      </main>
    </div>
  )
}
