/** Twins with a field whose source changed since it was translated. */
export const NEEDS_REVIEW = 'count(i18n.fields[outdated == true]) > 0'

/** The GROQ filter of a market list. Params: `$type`, `$language`. */
export function marketListFilter({
  languageField,
  filter,
  review,
}: {
  languageField: string
  /** Extra condition ANDed on. */
  filter?: string
  /** Only twins with a field to review. */
  review?: boolean
}): string {
  return [
    '_type == $type',
    `${languageField} == $language`,
    filter && `(${filter})`,
    review && NEEDS_REVIEW,
  ]
    .filter(Boolean)
    .join(' && ')
}
