import {describe, expect, test} from 'vitest'

import {fieldState, getAt, syncTwin, type SyncDocument} from '../src/core/sync'
import {migrateFromDocumentInternationalization} from '../src/migrate'
import {fakeClient} from './fake-client'
import {config, policy, source, syncOptions} from './fixtures'

const entry = (doc: SyncDocument, path: string) =>
  doc.i18n!.fields.find((field) => field.path === path)

const state = (doc: SyncDocument, path: string) => fieldState(entry(doc, path)!, getAt(doc, path))

/** A source with no title, no hero alt text and no heading in its hero section. */
const sparse = (): ReturnType<typeof source> => {
  const doc = source()
  delete doc.title
  doc.hero = {image: {_type: 'image', asset: {_ref: 'image-1'}}}
  doc.sections = [
    {_type: 'hero', _key: 'h1', hidden: false},
    {_type: 'image', _key: 'i1', url: 'https://example.com/a.jpg'},
  ]
  return doc
}

/** A twin from before Markets: its own text where the source has none. */
const legacy = (): SyncDocument => ({
  ...sparse(),
  _id: 'legacy-fr',
  language: 'fr',
  title: 'À propos',
  hero: {image: {_type: 'image', asset: {_ref: 'image-1'}}, altText: 'Une chaise'},
  sections: [
    {_type: 'hero', _key: 'h1', heading: 'Bienvenue', hidden: false},
    {_type: 'image', _key: 'i1', url: 'https://example.com/a.jpg'},
  ],
})

const PATHS = ['title', 'hero.altText', 'sections[_key=="h1"].heading']

describe('text the source has no value for', () => {
  test('untracked twin text is kept as translated, at the root and nested', () => {
    const {document} = syncTwin(policy, sparse(), legacy(), syncOptions)
    expect(document.title).toBe('À propos')
    expect(getAt(document, 'hero.altText')).toBe('Une chaise')
    expect(getAt(document, 'sections[_key=="h1"].heading')).toBe('Bienvenue')
    for (const path of PATHS) {
      expect(entry(document, path)?.sourceHash).toBe('')
      expect(state(document, path)).toBe('translated')
    }
  })

  test('it is flagged once the source gets a value, and kept', () => {
    const first = syncTwin(policy, sparse(), legacy(), syncOptions).document
    const {document} = syncTwin(policy, source(), first, syncOptions)
    expect(document.title).toBe('À propos')
    expect(getAt(document, 'hero.altText')).toBe('Une chaise')
    expect(getAt(document, 'sections[_key=="h1"].heading')).toBe('Bienvenue')
    for (const path of PATHS) expect(state(document, path)).toBe('changed')
  })

  test('re-syncing it changes nothing', () => {
    const first = syncTwin(policy, sparse(), legacy(), syncOptions).document
    expect(syncTwin(policy, sparse(), first, syncOptions).changed).toBe(false)
  })

  test('an empty source string counts as no value', () => {
    const {document} = syncTwin(policy, {...sparse(), title: ''}, legacy(), syncOptions)
    expect(document.title).toBe('À propos')
    expect(state(document, 'title')).toBe('translated')
  })

  test('empty twin text is not kept', () => {
    const {document} = syncTwin(policy, sparse(), {...legacy(), title: ''}, syncOptions)
    expect(document.title).toBeUndefined()
    expect(entry(document, 'title')).toBeUndefined()
  })
})

describe('steady state', () => {
  test('text that follows the source is cleared with it, at the root and nested', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    const {document} = syncTwin(policy, sparse(), first, syncOptions)
    expect(document.title).toBeUndefined()
    expect(getAt(document, 'hero.altText')).toBeUndefined()
    expect(getAt(document, 'sections[_key=="h1"].heading')).toBeUndefined()
    for (const path of PATHS) expect(entry(document, path)).toBeUndefined()
  })

  test('translated text whose source is cleared stays, flagged', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    const edited = {...first, title: 'À propos'}
    const {document} = syncTwin(policy, sparse(), edited, syncOptions)
    expect(document.title).toBe('À propos')
    expect(state(document, 'title')).toBe('changed')
  })
})

describe('migration', () => {
  test('a migrated twin keeps text the source does not have', async () => {
    const {client, store} = fakeClient([
      {...sparse(), _id: 'abc'},
      {...legacy(), _rev: 'r1'},
      {
        _id: 'meta-1',
        _type: 'translation.metadata',
        translations: [
          {_key: 'en', language: 'en', value: {_type: 'reference', _ref: 'abc'}},
          {_key: 'fr', language: 'fr', value: {_type: 'reference', _ref: 'legacy-fr'}},
        ],
      },
    ] as never)
    const result = await migrateFromDocumentInternationalization(client, {
      ...config,
      policy,
      apply: true,
      log: () => {},
    })
    expect(result.failed).toEqual([])
    const twin = store.get('legacy-fr')!
    expect(twin.title).toBe('À propos')
    expect(getAt(twin, 'hero.altText')).toBe('Une chaise')
    expect(getAt(twin, 'sections[_key=="h1"].heading')).toBe('Bienvenue')
    for (const path of PATHS) expect(state(twin, path)).toBe('translated')
  })
})
