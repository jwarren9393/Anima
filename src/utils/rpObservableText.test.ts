import { describe, expect, it } from 'vitest'
import {
  isLikelyPrivateThought,
  observableRpTextForOthers,
} from './rpObservableText'

describe('observableRpTextForOthers', () => {
  it('returns placeholder when nothing is witnessed', () => {
    expect(observableRpTextForOthers('*My hands are shaking.*')).toBe(
      '[No audible words or visible actions witnessed.]',
    )
  })

  it('keeps plain text, actions, and dialogue joined by spaces', () => {
    expect(observableRpTextForOthers('She nods. *I smile at you.* "Sure."')).toBe(
      'She nods. *I smile at you.* "Sure."',
    )
  })

  it('returns empty for blank input', () => {
    expect(observableRpTextForOthers('   ')).toBe('')
  })

  it('treats empty action as private', () => {
    expect(isLikelyPrivateThought('   ')).toBe(true)
  })
})
