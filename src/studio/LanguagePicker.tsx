import {useEffect, useState} from 'react'
import {useDocumentStore, type DocumentLanguageFilterComponent} from 'sanity'
import {usePaneRouter} from 'sanity/structure'

import {resolveMarkets, type MarketsConfig} from '../core/config'
import {setMarketLanguage} from './language'
import {MarketPicker, type MarketOption} from './MarketPicker'

/** One version of one language's document: published, or its draft. */
type Member = {_id: string; language?: string; outdated: number}

/** A language's document, published and draft together. */
type LanguageDocument = {
  id: string
  published: boolean
  draft: boolean
  outdated: number
}

/**
 * The source and its twins, whichever of them is open, published and drafts. The `defined` guard
 * matters: for a source, `i18n.source._ref` is null, and comparing to null would match every
 * other source document.
 */
const membersQuery = (
  languageField: string,
) => `*[_type == $type && !(_id in path("versions.**")) && (
  _id in [$id, $draftId] || i18n.source._ref == $id ||
  (defined(*[_id in [$id, $draftId]][0].i18n.source._ref) && (
    _id in [*[_id in [$id, $draftId]][0].i18n.source._ref, "drafts." + *[_id in [$id, $draftId]][0].i18n.source._ref] ||
    i18n.source._ref == *[_id in [$id, $draftId]][0].i18n.source._ref
  ))
)]{_id, "language": ${languageField}, "outdated": count(i18n.fields[outdated == true])}`

/** Groups published and draft versions by language. */
export function groupMembers(members: Member[]): Map<string, LanguageDocument> {
  const out = new Map<string, LanguageDocument>()
  for (const member of members) {
    if (!member.language) continue
    const isDraft = member._id.startsWith('drafts.')
    const id = member._id.replace(/^drafts\./, '')
    const current = out.get(member.language) ?? {id, published: false, draft: false, outdated: 0}
    if (isDraft) current.draft = true
    else current.published = true
    // A draft's review count is the one the editor is working on.
    if (isDraft || !current.draft) current.outdated = member.outdated
    out.set(member.language, current)
  }
  return out
}

function useMembers(languageField: string, id: string, type: string) {
  const store = useDocumentStore()
  const [members, setMembers] = useState<Map<string, LanguageDocument>>()
  useEffect(() => {
    const subscription = store
      .listenQuery(
        membersQuery(languageField),
        {id, draftId: `drafts.${id}`, type},
        {perspective: 'raw', tag: 'markets.picker'},
      )
      .subscribe({
        next: (result: Member[]) => setMembers(groupMembers(result)),
        error: () => setMembers(new Map()),
      })
    return () => subscription.unsubscribe()
  }, [store, languageField, id, type])
  return members
}

/**
 * Where a language's document stands against the source, as the picker's second line. Its
 * publishing state is shown beside it, as dots (`MarketOption.published`, `.draft`).
 */
export function statusText(
  language: string,
  sourceLanguage: string,
  sourceTitle: string,
  document: LanguageDocument | undefined,
): string {
  if (language === sourceLanguage) return 'Source'
  if (!document) return `Made when ${sourceTitle} is published`
  if (document.outdated > 0) return `${document.outdated} to review`
  return 'Up to date'
}

/**
 * The document header's market picker (`MarketPicker`) with this document's languages: each one's
 * publishing state and whether it needs review. Choosing one opens that language's document in
 * the same pane and switches the Studio's lists to it.
 */
function LanguagePicker({
  config,
  documentId,
  type,
}: {
  config: MarketsConfig
  documentId: string
  type: string
}) {
  const {languages, sourceLanguage, languageField} = resolveMarkets(config)
  const members = useMembers(languageField, documentId, type)
  const {replaceCurrent, routerPanesState, groupIndex, siblingIndex} = usePaneRouter()
  // A pane opened by document ID (a list row) is swapped for the picked language's document. A
  // pane opened from a fixed structure item (a singleton) has the item's ID instead: it follows
  // the Studio's language on its own, and swapping its ID would leave it unresolvable.
  const openedById = routerPanesState[groupIndex]?.[siblingIndex]?.id === documentId

  const current =
    [...(members ?? [])].find(([, document]) => document.id === documentId)?.[0] ?? sourceLanguage
  const currentLanguage = languages.find(({id}) => id === current) ?? {id: current, title: current}
  const sourceTitle = languages.find(({id}) => id === sourceLanguage)?.title ?? sourceLanguage

  const options: MarketOption[] | undefined = members
    ? languages.map((language) => {
        const document = members.get(language.id)
        return {
          language,
          status: statusText(language.id, sourceLanguage, sourceTitle, document),
          outdated: document?.outdated ?? 0,
          published: document?.published ?? false,
          draft: document?.draft ?? false,
          disabled: !document,
        }
      })
    : undefined

  return (
    <MarketPicker
      id={`markets-language-${documentId}`}
      current={currentLanguage}
      options={options}
      onPick={(language) => {
        const document = members?.get(language.id)
        if (!document) return
        setMarketLanguage(language.id)
        if (openedById && document.id !== documentId) replaceCurrent({id: document.id})
      }}
    />
  )
}

/** One component per document, kept so the header doesn't remount it on every resolve. */
const pickers = new Map<string, DocumentLanguageFilterComponent>()

export function languagePickerFor(
  config: MarketsConfig,
  documentId: string,
  type: string,
): DocumentLanguageFilterComponent {
  const key = `${type}:${documentId}`
  let picker = pickers.get(key)
  if (!picker) {
    picker = function MarketsLanguagePicker() {
      return <LanguagePicker config={config} documentId={documentId} type={type} />
    }
    pickers.set(key, picker)
  }
  return picker
}
