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
