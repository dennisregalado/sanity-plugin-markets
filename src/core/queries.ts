/**
 * GROQ for reading twins. Twins are found by `i18n.source._ref`, never by ID: migrated twins keep
 * their own IDs. Every query here takes the language field's name, `language` by default.
 */

/**
 * The ID of a document's group: the source's own ID, for the source and every twin. Use it inside
 * a projection: `"group": ${GROUP_ID}`.
 */
export const GROUP_ID = 'coalesce(i18n.source._ref, _id)'

/**
 * A filter for every document in the same group as the one in the enclosing projection (`^`),
 * itself included: `*[${sameGroup}]{language, "slug": slug.current}` lists a page's alternates
 * for `hreflang` and a language switcher.
 */
export const sameGroup = `(_id == coalesce(^.i18n.source._ref, ^._id) || i18n.source._ref == coalesce(^.i18n.source._ref, ^._id))`

/**
 * One document's version in `$language`: the source itself in the source language, else the twin.
 * Params: `$id` (the source's ID), `$language`.
 */
export function twinQuery(languageField = 'language'): string {
  return `*[(_id == $id || i18n.source._ref == $id) && ${languageField} == $language && !(_id in path("drafts.**"))][0]`
}

/**
 * Every twin of a source, published and drafts. Params: `$id` (the source's ID).
 */
export const TWINS_QUERY = `*[i18n.source._ref == $id]`

/**
 * A projection that swaps a reference to a source document for its twin in `$language` (falling
 * back to the source), for links stored as references to the source:
 * `link{..., "target": reference->${inLanguage()}}`.
 */
export function inLanguage(languageField = 'language'): string {
  return `{"group": ${GROUP_ID}, "self": @}{"doc": coalesce(*[(_id == ^.group || i18n.source._ref == ^.group) && ${languageField} == $language && !(_id in path("drafts.**"))][0], self)}.doc`
}
