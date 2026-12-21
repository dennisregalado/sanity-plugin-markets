import {describe, expect, test} from 'vitest'

import {
  countryFlag,
  flagCountry,
  languageCode,
  MARKET_SEARCH_THRESHOLD,
  marketCode,
  marketCountry,
  marketEmoji,
  marketMatches,
  marketName,
  publishingText,
} from '../src/studio/market'

const france = {id: 'fr', title: 'French', icon: '🇫🇷'}
const brazil = {id: 'pt-br', title: 'Portuguese', country: 'br'}
const esperanto = {id: 'eo', title: 'Esperanto'}

describe('market names', () => {
  test('reads a country from a flag emoji, and only from a flag', () => {
    expect(flagCountry('🇫🇷')).toBe('FR')
    expect(flagCountry(' 🇺🇸 ')).toBe('US')
    expect(flagCountry('🌐')).toBeUndefined()
    expect(flagCountry('FR')).toBeUndefined()
    expect(flagCountry(undefined)).toBeUndefined()
    expect(countryFlag('fr')).toBe('🇫🇷')
  })

  test("a language's country is its `country`, else its flag's", () => {
    expect(marketCountry(france)).toBe('FR')
    expect(marketCountry(brazil)).toBe('BR')
    expect(marketCountry({...france, country: 'CA'})).toBe('CA')
    expect(marketCountry({...france, country: 'Canada'})).toBe('FR')
    expect(marketCountry(esperanto)).toBeUndefined()
  })

  test('shows the flag and country code, else a globe and the language code', () => {
    expect([marketEmoji(france), marketCode(france), marketName(france)]).toEqual([
      '🇫🇷',
      'FR',
      'France',
    ])
    expect([marketEmoji(brazil), marketCode(brazil), marketName(brazil)]).toEqual([
      '🇧🇷',
      'BR',
      'Brazil',
    ])
    expect([marketEmoji(esperanto), marketCode(esperanto), marketName(esperanto)]).toEqual([
      '🌐',
      'EO',
      'Esperanto',
    ])
    expect(languageCode(brazil)).toBe('PT-BR')
  })
})

describe('market search', () => {
  test('shows past three markets', () => {
    expect(MARKET_SEARCH_THRESHOLD).toBe(3)
  })

  test("matches a country's name or code, or a language's name or code, ignoring case", () => {
    for (const query of ['braz', 'BR', 'portug', 'pt-', '  Brazil ', '']) {
      expect(marketMatches(brazil, query)).toBe(true)
    }
    expect(marketMatches(brazil, 'france')).toBe(false)
    expect(marketMatches(esperanto, 'esper')).toBe(true)
    expect(marketMatches(esperanto, 'br')).toBe(false)
  })
})

describe('publishing state', () => {
  test("names the dots: Sanity's published and draft", () => {
    expect(publishingText({published: true, draft: false})).toBe('Published')
    expect(publishingText({published: true, draft: true})).toBe(
      'Published, with unpublished changes',
    )
    expect(publishingText({published: false, draft: true})).toBe('Draft, not published')
    expect(publishingText({published: false, draft: false})).toBe('Not created yet')
  })
})
