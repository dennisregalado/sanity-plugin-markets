import {describe, expect, test} from 'vitest'

import {
  collectRefs,
  fieldState,
  getAt,
  hash,
  pathToString,
  stringToPath,
  syncTwin,
  topLevelDiff,
  type FieldEntry,
  type SyncDocument,
} from '../src/core/sync'
import {pieces, translateFields, withPieces, type Translator} from '../src/core/translate'
import {policy, source, syncOptions} from './fixtures'

const entry = (doc: SyncDocument, path: string) =>
  doc.i18n!.fields.find((field) => field.path === path)!

describe('syncTwin', () => {
  test('a new twin copies the source, maps references and records every text path', () => {
    const {document, changed} = syncTwin(policy, source(), undefined, syncOptions)
    expect(changed).toBe(true)
    expect(document._id).toBe('abc-fr')
    expect(document.language).toBe('fr')
    expect(document.title).toBe('About')
    expect(getAt(document, 'related._ref')).toBe('project-fr')
    expect(getAt(document, 'hero.image.asset._ref')).toBe('image-1')
    expect(document.i18n!.source).toEqual({_type: 'reference', _ref: 'abc', _weak: true})
    expect(document.i18n!.fields.map((field) => field.path).sort()).toEqual(
      ['body', 'cta.label', 'hero.altText', 'sections[_key=="h1"].heading', 'title'].sort(),
    )
    expect(fieldState(entry(document, 'title'), document.title)).toBe('follows')
  })

  test('untouched text follows the source; edited text stays and is flagged when it changes', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    const edited = {...first, title: 'À propos'}
    expect(fieldState(entry(edited, 'title'), edited.title)).toBe('translated')

    const next = {
      ...source(),
      title: 'About us',
      hero: {...(source().hero as object), altText: 'Two chairs'},
    }
    const {document} = syncTwin(policy, next, edited, syncOptions)
    expect(document.title).toBe('À propos')
    expect(fieldState(entry(document, 'title'), document.title)).toBe('changed')
    expect(entry(document, 'title').sourceText).toBe('About')
    expect(getAt(document, 'hero.altText')).toBe('Two chairs')
    expect(fieldState(entry(document, 'hero.altText'), 'Two chairs')).toBe('follows')
  })

  test('structure follows the source: new, removed and reordered items, text kept by _key', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    const sections = first.sections as {_key: string; heading?: string}[]
    const translated = {...first, sections: [{...sections[0], heading: 'Bienvenue'}, sections[1]]}

    const next = source()
    const [hero] = next.sections as object[]
    next.sections = [{_type: 'hero', _key: 'h2', heading: 'New', hidden: false}, hero]
    const {document} = syncTwin(policy, next, translated, syncOptions)
    const out = document.sections as {_key: string; heading?: string}[]
    expect(out.map((section) => section._key)).toEqual(['h2', 'h1'])
    expect(out[0].heading).toBe('New')
    expect(out[1].heading).toBe('Bienvenue')
    expect(document.i18n!.fields.some((field) => field.path.includes('i1'))).toBe(false)
  })

  test('shared fields always follow the source, local fields never do', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    const twin = {...first, visibility: 'hidden', slug: {_type: 'slug', current: 'a-propos'}}
    const {document} = syncTwin(policy, source(), twin, syncOptions)
    expect(document.visibility).toBe('public')
    expect(getAt(document, 'slug.current')).toBe('a-propos')
  })

  test('a migrated translation (no state yet) counts as translated, not outdated', () => {
    const legacy = {...source(), _id: 'legacy-fr', language: 'fr', title: 'À propos'}
    const {document} = syncTwin(policy, source(), legacy, syncOptions)
    expect(document._id).toBe('legacy-fr')
    expect(document.title).toBe('À propos')
    expect(fieldState(entry(document, 'title'), document.title)).toBe('translated')
  })

  test('a cleared field goes back to following the source', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    const {document} = syncTwin(policy, source(), {...first, title: undefined}, syncOptions)
    expect(document.title).toBe('About')
  })

  test('re-syncing an unchanged twin changes nothing', () => {
    const first = syncTwin(policy, source(), undefined, syncOptions).document
    expect(syncTwin(policy, source(), {...first, _rev: 'x'}, syncOptions).changed).toBe(false)
  })

  test('another language field name is written and never synced', () => {
    const {language: _language, ...rest} = source()
    const doc = {...rest, locale: 'en'}
    const custom = {
      ...policy,
      documents: {doc: {o: {...(policy.documents.doc as {o: object}).o, locale: 'local' as const}}},
    }
    const {document} = syncTwin(custom, doc, undefined, {...syncOptions, languageField: 'locale'})
    expect(document.locale).toBe('fr')
    expect(document.language).toBeUndefined()
  })

  test('references inside `keepReferencesIn` types stay on the source', () => {
    const {document} = syncTwin(policy, source(), undefined, {
      ...syncOptions,
      keepReferencesIn: ['link'],
    })
    expect(getAt(document, 'cta.reference._ref')).toBe('contact-en')
    expect(getAt(document, 'related._ref')).toBe('project-fr')
    expect([...collectRefs(source(), ['link'])].sort()).toEqual(['project-en'])
    expect([...collectRefs(source())].sort()).toEqual(['contact-en', 'project-en'])
  })

  test('a type with no policy is an error', () => {
    expect(() => syncTwin(policy, {_id: 'x', _type: 'other'}, undefined, syncOptions)).toThrow(
      /no policy for document type other/,
    )
  })
})

describe('field states', () => {
  const base: FieldEntry = {
    _key: 'k',
    _type: 'i18nField',
    path: 'title',
    mode: 'fallback',
    sourceHash: hash('About'),
    valueHash: hash('About'),
    outdated: false,
  }

  test.each([
    ['follows: the value the sync wrote', base, 'About', 'follows'],
    ['follows: no value yet', base, undefined, 'follows'],
    [
      'machine: an untouched machine translation',
      {...base, mode: 'auto', valueHash: hash('À propos')},
      'À propos',
      'machine',
    ],
    ['translated: an editor changed it', base, 'À propos', 'translated'],
    [
      'translated: an editor changed a machine translation',
      {...base, mode: 'auto'},
      'Autre',
      'translated',
    ],
    [
      'changed: edited, and the source changed since',
      {...base, outdated: true},
      'À propos',
      'changed',
    ],
    ['follows: outdated is ignored while untouched', {...base, outdated: true}, 'About', 'follows'],
  ] as const)('%s', (_name, entry, value, state) => {
    expect(fieldState(entry as FieldEntry, value)).toBe(state)
  })
})

describe('paths and hashes', () => {
  test('pathToString matches Sanity and round-trips', () => {
    const path = ['sections', {_key: 'a1'}, 'heading']
    expect(pathToString(path)).toBe('sections[_key=="a1"].heading')
    expect(stringToPath('sections[_key=="a1"].heading')).toEqual(path)
    expect(getAt(source(), 'sections[_key=="h1"].heading')).toBe('Welcome')
  })

  test('hash ignores key order', () => {
    expect(hash({a: 1, b: 2})).toBe(hash({b: 2, a: 1}))
    expect(hash('x')).not.toBe(hash('y'))
    expect(hash(undefined)).toBe('')
  })

  test('topLevelDiff sets changed fields and unsets removed ones', () => {
    expect(topLevelDiff({_id: 'x', a: 1, b: 2}, {_id: 'x', a: 1, c: 3})).toEqual({
      set: {c: 3},
      unset: ['b'],
    })
  })
})

// --- Machine translation -------------------------------------------------------------------------

/** French is the English upper-cased, prefixed, so tests can tell them apart. */
const fakeTranslator: Translator = async (items) =>
  Object.fromEntries(items.map((item) => [item.id, `FR ${item.text.toUpperCase()}`]))

/** syncTwin, the translations it wants, then syncTwin again: what `syncLanguage` does. */
async function syncTranslated(
  doc: SyncDocument,
  twin: SyncDocument | undefined,
  translator = fakeTranslator,
) {
  const first = syncTwin(policy, doc, twin, syncOptions)
  if (!first.wanted.size) return {...first, translated: new Map<string, unknown>()}
  const machine = await translateFields(
    first.wanted,
    translator,
    {id: 'en', title: 'English'},
    {id: 'fr', title: 'French'},
  )
  return {...syncTwin(policy, doc, twin, {...syncOptions, machine}), translated: machine}
}

describe('machine translation', () => {
  test('pieces and withPieces keep Portable Text structure and marks', () => {
    const value = [
      {
        _type: 'block',
        _key: 'b1',
        markDefs: [],
        children: [
          {_type: 'span', _key: 's1', text: 'We restore ', marks: []},
          {_type: 'span', _key: 's2', text: 'vintage', marks: ['strong']},
          {_type: 'span', _key: 's3', text: ' ', marks: []},
        ],
      },
      {_type: 'image', _key: 'i1', asset: {_ref: 'image-1'}},
    ]
    expect(pieces(value)).toEqual([
      {text: 'We restore ', block: 0},
      {text: 'vintage', block: 0},
    ])
    const out = withPieces(value, ['Nous restaurons ', 'vintage']) as typeof value
    expect(out[0].children!.map((child) => child.text)).toEqual([
      'Nous restaurons ',
      'vintage',
      ' ',
    ])
    expect(out[0].children![1].marks).toEqual(['strong'])
    expect(out[1]).toEqual(value[1])
    expect(value[0].children![0].text).toBe('We restore ')
  })

  test('a new twin gets machine translations of its text, marked machine, and nothing else', async () => {
    const {document, translated} = await syncTranslated(source(), undefined)
    expect([...translated.keys()].sort()).toEqual(
      ['body', 'cta.label', 'hero.altText', 'sections[_key=="h1"].heading', 'title'].sort(),
    )
    expect(document.title).toBe('FR ABOUT')
    expect(getAt(document, 'body[_key=="b1"].children[_key=="s1"].text')).toBe(
      'FR WE RESTORE CHAIRS.',
    )
    expect(getAt(document, 'slug.current')).toBe('about')
    expect(document.visibility).toBe('public')
    expect(entry(document, 'title').mode).toBe('auto')
    expect(fieldState(entry(document, 'title'), document.title)).toBe('machine')
  })

  test('a machine translation stays until the source changes, then is redone', async () => {
    const first = (await syncTranslated(source(), undefined)).document
    const again = syncTwin(policy, source(), first, syncOptions)
    expect(again.wanted.size).toBe(0)
    expect(again.changed).toBe(false)

    const {document, translated} = await syncTranslated({...source(), title: 'About us'}, first)
    expect([...translated.keys()]).toEqual(['title'])
    expect(document.title).toBe('FR ABOUT US')
    expect(document.body).toEqual(first.body)
  })

  test('text an editor changed is never machine-translated; it is flagged instead', async () => {
    const first = (await syncTranslated(source(), undefined)).document
    const edited = {...first, title: 'À propos'}
    const {document, translated} = await syncTranslated({...source(), title: 'About us'}, edited)
    expect(translated.has('title')).toBe(false)
    expect(document.title).toBe('À propos')
    expect(fieldState(entry(document, 'title'), document.title)).toBe('changed')
  })

  test('a field whose translation fails keeps the source and is wanted again', async () => {
    const failing: Translator = async (items) =>
      Object.fromEntries(
        items.filter((item) => item.text !== 'About').map((item) => [item.id, `FR ${item.text}`]),
      )
    const {document} = await syncTranslated(source(), undefined, failing)
    expect(document.title).toBe('About')
    expect(entry(document, 'title').mode).toBe('fallback')
    expect(syncTwin(policy, source(), document, syncOptions).wanted.has('title')).toBe(true)
    expect(entry(document, 'hero.altText').mode).toBe('auto')
  })

  test('a translator that throws leaves every field on the source', async () => {
    const broken: Translator = async () => {
      throw new Error('quota')
    }
    const {document, translated} = await syncTranslated(source(), undefined, broken)
    expect(translated.size).toBe(0)
    expect(document.title).toBe('About')
  })
})
