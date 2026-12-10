import { describe, expect, it } from 'vitest'
import { popBackNav, pushReturnNav, readReturnTo } from './settingsNav'

describe('settingsNav', () => {
  it('pushes and pops nested return destinations cleanly', () => {
    const s1 = pushReturnNav({ returnTo: '/' }, '/settings/creation-center')
    expect(s1).toEqual({
      returnStack: ['/', '/settings/creation-center'],
    })

    const s2 = pushReturnNav(s1, '/settings/creation-center/ws_1')
    expect(s2).toEqual({
      returnStack: [
        '/',
        '/settings/creation-center',
        '/settings/creation-center/ws_1',
      ],
    })

    const b1 = popBackNav(s2, '/settings')
    expect(b1.to).toBe('/settings/creation-center/ws_1')

    const b2 = popBackNav(b1.state, '/settings')
    expect(b2.to).toBe('/settings/creation-center')

    const b3 = popBackNav(b2.state, '/settings')
    expect(b3.to).toBe('/')
    expect(b3.state).toBeUndefined()
  })

  it('reads fallback when no valid returnTo is present', () => {
    expect(readReturnTo(null, '/settings')).toBe('/settings')
    expect(readReturnTo({ returnTo: '//evil.com' }, '/settings')).toBe(
      '/settings',
    )
  })
})
