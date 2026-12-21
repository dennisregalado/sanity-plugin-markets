import {describe, expect, test} from 'vitest'

import {defaultTwinId, resolveMarkets} from '../src/core/config'
import {marketsFunctionEvent} from '../src/core/event'
import {createDocumentPaths, marketsLocalization} from '../src/core/paths'
import {inLanguage, twinQuery} from '../src/core/queries'
import {alignKeys, findPairs} from '../src/migrate'
import {marketListFilter} from '../src/studio/filter'
import {marketSingletonDefinitions} from '../src/studio/singletons'

const languages = [
  {id: 'en', title: 'English'},
  {id: 'fr', title: 'French'},
  {id: 'de', title: 'German'},
]

describe('resolveMarkets', () => {
  test('fills in defaults: first language is the source, `language` field, no machine translation', () => {
    const config = resolveMarkets({languages, types: ['page']})
    expect(config.sourceLanguage).toBe('en')
    expect(config.targetLanguages).toEqual(['fr', 'de'])
    expect(config.languageField).toBe('language')
    expect(config.machineTranslation).toBe(false)
    expect(config.twinId('abc', 'fr')).toBe('abc-fr')
  })

  test('takes another source language and a custom twin ID', () => {
    const config = resolveMarkets({
      languages,
      sourceLanguage: 'fr',
      types: ['page'],
      twinId: (id, l) => `${l}.${id}`,
    })
    expect(config.targetLanguages).toEqual(['en', 'de'])
    expect(config.twinId('abc', 'de')).toBe('de.abc')
  })

  test('rejects a config that cannot work', () => {
    expect(() => resolveMarkets({languages: [], types: []})).toThrow(/empty/)
    expect(() => resolveMarkets({languages: [...languages, languages[0]], types: []})).toThrow(
      /twice/,
    )
    expect(() => resolveMarkets({languages, sourceLanguage: 'es', types: []})).toThrow(
      /es isn't one of/,
    )
    expect(() =>
      resolveMarkets({
        languages,
        types: ['page'],
        singletons: [{id: 's', type: 'settings', title: 'S'}],
      }),
    ).toThrow(/not a synced type/)
  })
})

describe('defaultTwinId', () => {
  test("a singleton's twin swaps its language suffix; other documents get one", () => {
    expect(defaultTwinId('settings-en', 'fr', 'en')).toBe('settings-fr')
    expect(defaultTwinId('drafts.0d6197fa', 'fr', 'en')).toBe('0d6197fa-fr')
    expect(defaultTwinId('recent', 'fr', 'en')).toBe('recent-fr')
  })
})

describe('createDocumentPaths', () => {
  const documentPath = createDocumentPaths({
    defaultLanguage: 'en',
    routes: {page: '/', article: '/journal/'},
  })

  test('prefixes other languages, never the default one', () => {
    expect(documentPath('page', 'about')).toBe('/about')
    expect(documentPath('page', 'about', 'fr')).toBe('/fr/about')
    expect(documentPath('article', '/chair', 'en')).toBe('/journal/chair')
    expect(documentPath('article', 'chair', 'fr')).toBe('/fr/journal/chair')
  })

  test("an empty page slug is the language's home, with no trailing slash", () => {
    expect(documentPath('page', '')).toBe('/')
    expect(documentPath('page', '', 'fr')).toBe('/fr')
  })

  test('takes another prefix and refuses an unknown type', () => {
    const regional = createDocumentPaths({
      defaultLanguage: 'en',
      routes: {page: '/'},
      languagePrefix: (language) => `/${language.toLowerCase()}-ca`,
    })
    expect(regional('page', 'about', 'FR')).toBe('/fr-ca/about')
    expect(() => documentPath('product', 'x')).toThrow(/no route for document type product/)
  })
})

describe('marketsLocalization', () => {
  test('gives other plugins the source language, field, languages and group', () => {
    const localization = marketsLocalization({
      languages: [
        {id: 'fr', title: 'French', icon: '🇫🇷'},
        {id: 'en', title: 'English'},
      ],
      sourceLanguage: 'en',
      languageField: 'locale',
      types: ['page'],
    })
    expect(localization).toMatchObject({
      defaultLanguage: 'en',
      field: 'locale',
      languages: [
        {id: 'en', title: 'English'},
        {id: 'fr', title: 'French', icon: '🇫🇷'},
      ],
      group: 'coalesce(i18n.source._ref, _id)',
    })
    expect(localization.prefix('fr')).toBe('/fr')
  })

  test('takes the same prefix option as createDocumentPaths', () => {
    const localization = marketsLocalization(
      {languages, types: ['page']},
      {languagePrefix: (language) => `/${language}-ca`},
    )
    expect(localization.prefix('fr')).toBe('/fr-ca')
  })

  test("passes each language's country on, and leaves out what isn't set", () => {
    const localization = marketsLocalization({
      languages: [
        {id: 'en', title: 'English', icon: '🇺🇸'},
        {id: 'pt-br', title: 'Portuguese', country: 'BR'},
      ],
      types: ['page'],
    })
    expect(localization.languages).toStrictEqual([
      {id: 'en', title: 'English', icon: '🇺🇸'},
      {id: 'pt-br', title: 'Portuguese', country: 'BR'},
    ])
  })
})

describe('the Function event', () => {
  test('matches published source documents of the synced types only', () => {
    const event = marketsFunctionEvent({
      languages,
      types: ['page', 'settings'],
      languageField: 'locale',
    })
    expect(event.on).toEqual(['create', 'update', 'delete'])
    expect(event.filter).toBe('_type in ["page","settings"] && locale == "en"')
    expect(event.projection).toContain('delta::operation()')
  })
})

describe('GROQ helpers', () => {
  test('use the language field they are given', () => {
    expect(twinQuery('locale')).toContain('locale == $language')
    expect(inLanguage()).toContain('language == $language')
    expect(marketListFilter({languageField: 'locale'})).toBe(
      '_type == $type && locale == $language',
    )
    expect(
      marketListFilter({languageField: 'language', filter: 'archived != true', review: true}),
    ).toBe(
      '_type == $type && language == $language && (archived != true) && count(i18n.fields[outdated == true]) > 0',
    )
  })
})

describe('per-language singletons', () => {
  test('one Studio singleton per singleton and language, starting in its language', () => {
    const definitions = marketSingletonDefinitions({
      languages: languages.slice(0, 2),
      types: ['settings'],
      singletons: [{id: 'settings', type: 'settings', title: 'Settings'}],
    })
    expect(definitions).toEqual([
      {
        id: 'settings.en',
        documentId: 'settings-en',
        schemaType: 'settings',
        title: 'Settings (English)',
        initialValue: {language: 'en'},
      },
      {
        id: 'settings.fr',
        documentId: 'settings-fr',
        schemaType: 'settings',
        title: 'Settings (French)',
        initialValue: {language: 'fr'},
      },
    ])
  })
})

describe('migrating from document-internationalization', () => {
  test('findPairs links each translation to its source and notes what it leaves', () => {
    const exists = (id: string) => ['a-en', 'a-fr', 'a-de', 'b-fr'].includes(id)
    const {pairs, notes} = findPairs(
      [
        {
          _id: 'm1',
          translations: [
            {language: 'en', value: {_ref: 'a-en'}},
            {language: 'fr', value: {_ref: 'a-fr'}},
            {language: 'es', value: {_ref: 'a-es'}},
          ],
        },
        {_id: 'm2', translations: [{language: 'fr', value: {_ref: 'b-fr'}}]},
        {
          _id: 'm3',
          translations: [
            {language: 'en', value: {_ref: 'a-en'}},
            {language: 'de', value: {_ref: 'gone'}},
          ],
        },
      ],
      {sourceLanguage: 'en', targetLanguages: ['fr', 'de'], exists},
    )
    expect(pairs).toEqual([{source: 'a-en', twin: 'a-fr', language: 'fr'}])
    expect(notes).toEqual([
      "a-es: es isn't a configured language; left as is",
      'm2: no en document; nothing to link',
      "m3: de translation gone doesn't exist",
    ])
  })

  test('alignKeys gives same-shaped arrays the source’s keys, so translations land on their items', () => {
    const source = {
      sections: [
        {_type: 'hero', _key: 'h1', items: [{_type: 'x', _key: 'x1'}]},
        {_type: 'cta', _key: 'c1'},
      ],
    }
    const twin = {
      sections: [
        {_type: 'hero', _key: 'zz', items: [{_type: 'x', _key: 'yy'}]},
        {_type: 'cta', _key: 'qq'},
      ],
    }
    const {value, changed} = alignKeys(twin, source)
    expect(changed).toBe(true)
    expect(value).toEqual(source)

    const different = {sections: [{_type: 'cta', _key: 'qq'}]}
    expect(alignKeys(different, source)).toEqual({value: different, changed: false})
  })
})
