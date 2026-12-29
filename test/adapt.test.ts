import {describe, expect, test} from 'vitest'

import {isPatchAllowed} from '../src/core/guard'
import {fieldRole} from '../src/core/policy'
import {entryState, getAt, syncTwin, type FieldEntry, type SyncDocument} from '../src/core/sync'
import {findPairs, migrateFromDocumentInternationalization} from '../src/migrate'
import {resetToSource} from '../src/studio/twin-patch'
import {fakeClient, type Doc} from './fake-client'
import {adaptPolicy as policy, config, policy as plainPolicy, source, syncOptions} from './fixtures'

type Section = {_type: string; _key: string; heading?: string; hidden?: boolean}

const entry = (doc: SyncDocument, path: string) =>
  doc.i18n!.fields.find((field) => field.path === path) as FieldEntry
const state = (doc: SyncDocument, path: string) => entryState(policy, 'doc', doc, entry(doc, path))
const sync = (src: SyncDocument, twin?: SyncDocument, options = syncOptions) =>
  syncTwin(policy, src, twin, options).document
const keys = (doc: SyncDocument) => (doc.sections as Section[]).map((section) => section._key)
const sections = (doc: SyncDocument) => doc.sections as Section[]

/** The source with a third section, first. */
const withNewSection = () => {
  const next = source()
  next.sections = [{_type: 'hero', _key: 'h2', heading: 'New', hidden: false}, ...sections(next)]
  return next
}

describe('adapt fields: sync', () => {
  test('a new twin follows the source, with an adapt entry beside the text entries inside', () => {
    const doc = sync(source())
    expect(sections(doc)).toEqual(sections(source()))
    expect(entry(doc, 'sections')).toMatchObject({role: 'adapt', outdated: false})
    expect(entry(doc, 'sections[_key=="h1"].heading')).toBeDefined()
    expect(state(doc, 'sections')).toBe('follows')
    expect(state(doc, 'visibility')).toBe('follows')
    expect(getAt(doc, 'related._ref')).toBe('project-fr')
  })

  test('untouched, it follows source changes; translated text inside is not an override', () => {
    const first = sync(source())
    const translated = {
      ...first,
      sections: [{...sections(first)[0], heading: 'Bienvenue'}, sections(first)[1]],
    }
    expect(state(translated, 'sections')).toBe('follows')

    const doc = sync(withNewSection(), translated)
    expect(keys(doc)).toEqual(['h2', 'h1', 'i1'])
    expect(sections(doc)[1].heading).toBe('Bienvenue')
    expect(state(doc, 'sections')).toBe('follows')
  })

  test('reordering in a twin overrides it: kept, then flagged when the source changes', () => {
    const first = sync(source())
    const reordered = {...first, sections: [...sections(first)].reverse()}
    expect(state(reordered, 'sections')).toBe('overridden')

    const again = sync(source(), reordered)
    expect(keys(again)).toEqual(['i1', 'h1'])
    expect(entry(again, 'sections').outdated).toBe(false)
    // The value is the market's whole: the text entries inside it are gone.
    expect(again.i18n!.fields.some((field) => field.path.startsWith('sections['))).toBe(false)

    const changed = sync(withNewSection(), again)
    expect(keys(changed)).toEqual(['i1', 'h1'])
    expect(state(changed, 'sections')).toBe('changed')
  })

  test('adding, removing or changing a shared value inside are overrides too', () => {
    const first = sync(source())
    const [hero, image] = sections(first)
    const extra = {_type: 'image', _key: 'i2', url: 'https://example.com/b.jpg'}
    for (const value of [[hero], [hero, image, extra], [{...hero, hidden: true}, image], []]) {
      const twin = {...first, sections: value}
      expect(state(twin, 'sections')).toBe('overridden')
      expect(sync(withNewSection(), twin).sections).toEqual(value)
    }
  })

  test('a setting or a reference: overridden or cleared in a twin, it stays the market’s', () => {
    const first = sync(source())
    const hidden = {...first, visibility: 'hidden'}
    expect(state(hidden, 'visibility')).toBe('overridden')
    expect(sync({...source(), visibility: 'draft'}, hidden).visibility).toBe('hidden')

    const cleared: SyncDocument = {...first}
    delete cleared.related
    expect(state(cleared, 'related')).toBe('overridden')
    const doc = sync(source(), cleared)
    expect(doc.related).toBeUndefined()
    expect(state(doc, 'related')).toBe('overridden')
  })

  test('a reference that follows is remapped when the target’s twin appears', () => {
    const first = sync(source(), undefined, {...syncOptions, mapRef: (id: string) => id})
    expect(getAt(first, 'related._ref')).toBe('project-en')
    const doc = sync(source(), first)
    expect(getAt(doc, 'related._ref')).toBe('project-fr')
    expect(state(doc, 'related')).toBe('follows')
  })

  test('with no entry yet, an equal value follows and a different one is kept as an override', () => {
    const legacy = {
      ...source(),
      _id: 'abc-fr',
      language: 'fr',
      related: {_type: 'reference', _ref: 'project-fr'},
      sections: [{...sections(source())[0], heading: 'Bienvenue'}, sections(source())[1]],
      visibility: 'hidden',
    }
    const doc = sync(source(), legacy)
    expect(state(doc, 'sections')).toBe('follows')
    expect(sections(doc)[0].heading).toBe('Bienvenue')
    expect(state(doc, 'related')).toBe('follows')
    expect(doc.visibility).toBe('hidden')
    expect(entry(doc, 'visibility').outdated).toBe(false)
    expect(state(doc, 'visibility')).toBe('overridden')
  })

  test('a value only the twin has is kept; one the source removed while followed goes', () => {
    const noRelated = source()
    delete noRelated.related
    const first = sync(noRelated)
    const added = sync(noRelated, {...first, related: {_type: 'reference', _ref: 'other'}})
    expect(getAt(added, 'related._ref')).toBe('other')
    expect(state(added, 'related')).toBe('overridden')

    const following = sync(source())
    expect(sync(noRelated, following).related).toBeUndefined()
  })
})

describe('adapt fields: the Studio', () => {
  const twin = () => sync(source())
  const allowed = (
    basePath: (string | {_key: string} | number)[],
    patch: {type: string; path: unknown[]; value?: unknown},
  ) => isPatchAllowed(policy, 'doc', twin(), basePath, patch as never)

  test('an adapt field and its contents are editable; text inside keeps its role', () => {
    const doc = twin()
    expect(fieldRole(policy, 'doc', doc, ['sections'])).toBe('adapt')
    expect(fieldRole(policy, 'doc', doc, ['sections', {_key: 'h1'}])).toBe('adapt')
    expect(fieldRole(policy, 'doc', doc, ['sections', {_key: 'h1'}, 'hidden'])).toBe('adapt')
    expect(fieldRole(policy, 'doc', doc, ['sections', {_key: 'h1'}, 'heading'])).toBe('text')
    expect(fieldRole(policy, 'doc', doc, ['visibility'])).toBe('adapt')
    expect(fieldRole(policy, 'doc', doc, ['hero', 'image'])).toBe('shared')
  })

  test('the guard lets adding, removing, reordering and setting through, and nothing else', () => {
    const [hero, image] = sections(twin())
    expect(allowed(['sections'], {type: 'insert', path: [{_key: 'h1'}], value: [hero]})).toBe(true)
    expect(allowed(['sections'], {type: 'unset', path: [{_key: 'i1'}]})).toBe(true)
    expect(allowed(['sections'], {type: 'set', path: [], value: [image, hero]})).toBe(true)
    expect(allowed(['sections', {_key: 'h1'}], {type: 'set', path: ['hidden'], value: true})).toBe(
      true,
    )
    expect(allowed(['visibility'], {type: 'set', path: [], value: 'hidden'})).toBe(true)
    expect(allowed([], {type: 'set', path: [], value: {...twin(), sections: [image]}})).toBe(true)
    expect(allowed(['hero'], {type: 'set', path: ['image'], value: null})).toBe(false)
    expect(
      isPatchAllowed(plainPolicy, 'doc', twin(), ['sections'], {type: 'unset', path: []}),
    ).toBe(false)
  })

  test('Reset to source drops the override in the draft and follows the source again', async () => {
    const first = sync(source())
    const overridden = sync(withNewSection(), {...first, sections: [sections(first)[1]]})
    const published = {...overridden, _rev: 'r1'} as Doc
    const {client, store} = fakeClient([
      {...withNewSection(), _id: 'abc'},
      {_id: 'project-fr', _type: 'doc', language: 'fr', i18n: {...first.i18n!, fields: []}},
      published,
    ])
    await resetToSource(client, 'abc-fr', 'abc', entry(overridden, 'sections'), {
      ...config,
      policy,
    })
    const draft = store.get('drafts.abc-fr')!
    expect(keys(draft)).toEqual(['h2', 'h1', 'i1'])
    expect(state(draft, 'sections')).toBe('follows')
    expect(entry(draft, 'sections[_key=="h2"].heading')).toBeDefined()
    expect(draft.visibility).toBe('public')
    expect(store.get('abc-fr')).toEqual(published)
  })
})

describe('adapt fields: migration', () => {
  test('findPairs reads the language from _key when entries have no language field', () => {
    const metas = [
      {
        _id: 'm1',
        translations: [
          {_key: 'en', value: {_ref: 'abc'}},
          {_key: 'fr', value: {_ref: 'legacy-fr'}},
        ],
      },
    ]
    const options = {sourceLanguage: 'en', targetLanguages: ['fr'], exists: () => true}
    expect(findPairs(metas, options).pairs).toEqual([
      {source: 'abc', twin: 'legacy-fr', language: 'fr'},
    ])
    const custom = [{_id: 'm2', translations: [{_key: 'a', market: 'en', value: {_ref: 'abc'}}]}]
    expect(findPairs(custom as never, {...options, languageKey: 'market'}).notes).toEqual([])
  })

  const dataset = (): Doc[] => [
    {...source(), _id: 'abc'},
    {
      ...source(),
      _id: 'legacy-fr',
      _rev: 'r1',
      language: 'fr',
      title: 'À propos',
      visibility: 'hidden',
      sections: [...sections(source())].reverse(),
    },
    {
      _id: 'meta-1',
      _type: 'market.metadata',
      markets: [
        {_key: 'en', _type: 'marketReference', value: {_type: 'reference', _ref: 'abc'}},
        {_key: 'fr', _type: 'marketReference', value: {_type: 'reference', _ref: 'legacy-fr'}},
      ],
    },
  ]
  const migrate = (client: never, usePolicy = policy) =>
    migrateFromDocumentInternationalization(client, {
      ...config,
      policy: usePolicy,
      apply: true,
      metadataType: 'market.metadata',
      metadataField: 'markets',
      log: () => {},
    })

  test('a twin’s differing adapt values are kept as overrides, from another metadata shape', async () => {
    const {client, store} = fakeClient(dataset())
    const result = await migrate(client)
    expect(result.pairs).toEqual([{source: 'abc', twin: 'legacy-fr', language: 'fr'}])
    expect(result.failed).toEqual([])
    const twin = store.get('legacy-fr')!
    expect(twin.i18n?.source._ref).toBe('abc')
    expect(twin.title).toBe('À propos')
    expect(keys(twin)).toEqual(['i1', 'h1'])
    expect(twin.visibility).toBe('hidden')
    expect(state(twin, 'sections')).toBe('overridden')
    expect(state(twin, 'related')).toBe('follows')
    expect(store.has('meta-1')).toBe(false)
  })

  test('without adapt, the same twin takes the source’s structure and settings', async () => {
    const {client, store} = fakeClient(dataset())
    await migrate(client, plainPolicy)
    const twin = store.get('legacy-fr')!
    expect(keys(twin)).toEqual(['h1', 'i1'])
    expect(twin.visibility).toBe('public')
  })
})
