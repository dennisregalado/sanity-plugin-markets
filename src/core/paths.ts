import {resolveMarkets, type MarketsConfig} from './config'
import {GROUP_ID} from './queries'

/**
 * Site paths per language, for any framework: the Studio (previews, link pickers), a Worker or
 * server, and Functions all build the same URL from a type, a slug and a language.
 */

export type DocumentPathsOptions = {
  /** The language served without a prefix. Usually the source language. */
  defaultLanguage: string
  /** Route prefix per document type, before the slug: `{page: '/', article: '/journal/'}`. */
  routes: Record<string, string>
  /** The prefix for a language other than `defaultLanguage`. Defaults to `/<language>`. */
  languagePrefix?: (language: string) => string
}

export type DocumentPath = (type: string, slug: string, language?: string | null) => string

/**
 * A `documentPath(type, slug, language)` for your routes: `/about`, `/fr/about`,
 * `/journal/chair`, `/fr/journal/chair`. An empty slug on a `/` route is the language's home: `/`
 * and `/fr`, never `/fr/`. Throws for a type with no route.
 */
export function createDocumentPaths({
  defaultLanguage,
  routes,
  languagePrefix = (language) => `/${language}`,
}: DocumentPathsOptions): DocumentPath {
  return (type, slug, language) => {
    const route = routes[type]
    if (route === undefined) throw new Error(`markets: no route for document type ${type}`)
    const prefix = language && language !== defaultLanguage ? languagePrefix(language) : ''
    const path = `${route}${slug.replace(/^\/+/, '')}`
    return prefix && path === '/' ? prefix : `${prefix}${path}`
  }
}

/**
 * A site's languages as other plugins take them (`localization` in
 * `sanity-plugin-search-listing`, `sanity-plugin-link-picker` and
 * `sanity-plugin-visual-editor`): one object, built from the Markets config, so every plugin
 * agrees on the field, the default language and the prefixes.
 */
export type MarketsLocalization = {
  /** The language served without a prefix: the source language. */
  defaultLanguage: string
  /** The field that holds a document's language. */
  field: string
  /** Every language, the source first, with its title, icon and country. */
  languages: {id: string; title: string; icon?: string; country?: string}[]
  /** The path prefix of a language other than `defaultLanguage`: `/fr`. */
  prefix: (language: string) => string
  /**
   * A GROQ expression that is the same for a document and every language version of it: the
   * source's ID. `*[_type == $type && ${group} == $group]` lists a page's languages.
   */
  group: string
}

/**
 * The Markets config as other plugins' `localization` option. `languagePrefix` is the same
 * option `createDocumentPaths` takes, for sites whose prefixes aren't `/<language>`.
 *
 * ```ts
 * searchListing({localization: marketsLocalization(markets)})
 * ```
 */
export function marketsLocalization(
  config: MarketsConfig,
  {
    languagePrefix = (language: string) => `/${language}`,
  }: {
    languagePrefix?: (language: string) => string
  } = {},
): MarketsLocalization {
  const resolved = resolveMarkets(config)
  const source = resolved.languages.filter(({id}) => id === resolved.sourceLanguage)
  const others = resolved.languages.filter(({id}) => id !== resolved.sourceLanguage)
  return {
    defaultLanguage: resolved.sourceLanguage,
    field: resolved.languageField,
    languages: [...source, ...others].map(({id, title, icon, country}) => {
      const language: MarketsLocalization['languages'][number] = {id, title}
      if (icon !== undefined) language.icon = icon
      if (country !== undefined) language.country = country
      return language
    }),
    prefix: languagePrefix,
    group: GROUP_ID,
  }
}
