/**
 * How the document header's market picker names a language: as a market, by its country, the way
 * `sanity-plugin-visual-editor`'s preview bar does. A language's country is its `country`, or else
 * the country of its flag `icon` (`🇫🇷` → `FR`). Flags are emoji, so nothing is loaded for them.
 */
import type {MarketLanguage} from '../core/config'

/** More markets than this, and the picker gets a search field, like the perspective switcher's. */
export const MARKET_SEARCH_THRESHOLD = 3

const REGIONAL_A = 0x1f1e6

/** The country of a flag emoji (two regional indicator letters): `🇫🇷` → `FR`. */
export function flagCountry(icon: string | undefined): string | undefined {
  // By code point: each regional indicator letter is one, outside the BMP
  const codes: number[] = []
  for (const letter of icon?.trim() ?? '') codes.push((letter.codePointAt(0) ?? 0) - REGIONAL_A)
  if (codes.length !== 2 || codes.some((code) => code < 0 || code > 25)) return undefined
  return String.fromCharCode(...codes.map((code) => code + 65))
}

/** The flag emoji of a country code: `FR` → `🇫🇷`. */
export function countryFlag(country: string): string {
  return String.fromCodePoint(
    ...country
      .toUpperCase()
      .split('')
      .map((letter) => REGIONAL_A + letter.charCodeAt(0) - 65),
  )
}

/** A language's market country, uppercase: its `country`, else its flag's. */
export function marketCountry(language: MarketLanguage): string | undefined {
  if (language.country && /^[a-z]{2}$/i.test(language.country)) {
    return language.country.toUpperCase()
  }
  return flagCountry(language.icon)
}

/** The market's mark: the language's icon, its country's flag, or a globe. */
export function marketEmoji(language: MarketLanguage): string {
  if (language.icon) return language.icon
  const country = marketCountry(language)
  return country ? countryFlag(country) : '🌐'
}

/** The market's short code on the pill: its country (`FR`), else its language (`PT-BR`). */
export function marketCode(language: MarketLanguage): string {
  return marketCountry(language) ?? languageCode(language)
}

/** A language's code as the header shows it: `EN`, `PT-BR`. */
export function languageCode(language: MarketLanguage): string {
  return language.id.toUpperCase()
}

let regionNames: Intl.DisplayNames | null | undefined

/** The market's name in the menu: its country's English name, else its language's title. */
export function marketName(language: MarketLanguage): string {
  const country = marketCountry(language)
  if (!country) return language.title
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], {type: 'region'})
    } catch {
      regionNames = null
    }
  }
  return regionNames?.of(country) ?? language.title
}

/** Whether a market matches a search: its country's name or code, or its language's. */
export function marketMatches(language: MarketLanguage, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [marketName(language), marketCountry(language), language.title, language.id].some((text) =>
    text?.toLowerCase().includes(q),
  )
}

/** The publishing state's words, for the dots' tooltip and label. */
export function publishingText({published, draft}: {published: boolean; draft: boolean}): string {
  if (published && draft) return 'Published, with unpublished changes'
  if (published) return 'Published'
  if (draft) return 'Draft, not published'
  return 'Not created yet'
}
