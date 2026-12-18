import {describe, expect, test} from 'vitest'

import {isPatchAllowed} from '../src/core/guard'
import {fieldRole} from '../src/core/policy'
import {syncTwin} from '../src/core/sync'
import {isTwin} from '../src/core/twin'
import {config, policy, source, syncOptions} from './fixtures'

const twin = () => syncTwin(policy, source(), undefined, syncOptions).document

describe('field roles in a twin', () => {
  test('text and local fields are editable; settings and structure are not', () => {
    const doc = twin()
    expect(fieldRole(policy, 'doc', doc, ['title'])).toBe('text')
    expect(fieldRole(policy, 'doc', doc, ['slug'])).toBe('local')
    expect(fieldRole(policy, 'doc', doc, ['slug', 'current'])).toBe('local')
    expect(fieldRole(policy, 'doc', doc, ['visibility'])).toBe('shared')
    expect(fieldRole(policy, 'doc', doc, ['sections'])).toBe('container')
    expect(fieldRole(policy, 'doc', doc, ['sections', {_key: 'h1'}])).toBe('container')
    expect(fieldRole(policy, 'doc', doc, ['sections', {_key: 'h1'}, 'heading'])).toBe('text')
    expect(fieldRole(policy, 'doc', doc, ['sections', 0, 'hidden'])).toBe('shared')
    expect(fieldRole(policy, 'doc', doc, ['sections', {_key: 'i1'}, 'url'])).toBe('shared')
    expect(fieldRole(policy, 'doc', doc, ['body', {_key: 'b1'}, 'children'])).toBe('text')
    expect(fieldRole(policy, 'doc', doc, ['unknown'])).toBe('shared')
  })

  test('only synced types in another language are twins', () => {
    expect(isTwin(config, twin())).toBe(true)
    expect(isTwin(config, source())).toBe(false)
    expect(isTwin(config, {_type: 'other', language: 'fr'})).toBe(false)
    expect(isTwin(config, undefined)).toBe(false)
  })
})

describe('the structure lock', () => {
  const allowed = (
    basePath: (string | {_key: string} | number)[],
    patch: {type: string; path: unknown[]; value?: unknown},
  ) => isPatchAllowed(policy, 'doc', twin(), basePath, patch as never)

  test('edits inside text, Portable Text and local fields go through', () => {
    expect(
      allowed(['sections'], {type: 'set', path: [{_key: 'h1'}, 'heading'], value: 'Bienvenue'}),
    ).toBe(true)
    expect(allowed(['body'], {type: 'insert', path: [{_key: 'b1'}], value: undefined})).toBe(true)
    expect(
      allowed(['body', {_key: 'b1'}], {type: 'diffMatchPatch', path: ['children'], value: '@@'}),
    ).toBe(true)
    expect(allowed([], {type: 'set', path: ['slug', 'current'], value: 'a-propos'})).toBe(true)
  })

  test('adding, removing and moving array items is blocked', () => {
    expect(allowed(['sections'], {type: 'insert', path: [{_key: 'h1'}]})).toBe(false)
    expect(allowed(['sections'], {type: 'unset', path: [{_key: 'i1'}]})).toBe(false)
    expect(allowed(['sections'], {type: 'unset', path: []})).toBe(false)
  })

  test('a custom input that sets the whole array may change text, not order or membership', () => {
    const [hero, image] = twin().sections as Record<string, unknown>[]
    const renamed = [{...hero, heading: 'Bienvenue'}, image]
    expect(allowed(['sections'], {type: 'set', path: [], value: renamed})).toBe(true)
    expect(allowed(['sections'], {type: 'set', path: [], value: [image, hero]})).toBe(false)
    expect(allowed(['sections'], {type: 'set', path: [], value: [hero]})).toBe(false)
    expect(
      allowed(['sections'], {type: 'set', path: [], value: [{...hero, hidden: true}, image]}),
    ).toBe(false)
  })

  test('shared values only take a set that changes nothing', () => {
    expect(allowed(['visibility'], {type: 'set', path: [], value: 'public'})).toBe(true)
    expect(allowed(['visibility'], {type: 'set', path: [], value: 'hidden'})).toBe(false)
    expect(allowed(['sections', {_key: 'h1'}], {type: 'set', path: ['hidden'], value: true})).toBe(
      false,
    )
  })

  test('setIfMissing only fills in, so it goes through', () => {
    expect(allowed(['sections'], {type: 'setIfMissing', path: [], value: []})).toBe(true)
  })
})
