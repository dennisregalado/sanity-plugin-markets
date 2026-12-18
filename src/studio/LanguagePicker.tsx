import {ChevronDownIcon} from '@sanity/icons/ChevronDown'
import {EarthGlobeIcon} from '@sanity/icons/EarthGlobe'
import {Box, Button, Flex, Label, Spinner, Text} from '@sanity/ui'
import {Menu, MenuButton, MenuItem} from '@sanity/ui/menu'
import {useEffect, useState, type ComponentProps, type ComponentType} from 'react'
import {
  DefaultPreview,
  useDocumentPreviewStore,
  useDocumentStore,
  useSchema,
  type DocumentLanguageFilterComponent,
} from 'sanity'
import {usePaneRouter} from 'sanity/structure'

import {resolveMarkets, type MarketLanguage, type MarketsConfig} from '../core/config'
import {setMarketLanguage} from './language'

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

/** The language's status, as the picker's subtitle. */
export function statusText(
  language: string,
  sourceLanguage: string,
  sourceTitle: string,
  document: LanguageDocument | undefined,
): string {
  const publishing =
    document && !document.published ? ' · Draft' : document?.draft ? ' · Edited' : ''
  if (language === sourceLanguage) return `Source${publishing}`
  if (!document) return `Made when ${sourceTitle} is published`
  if (document.outdated > 0) return `${document.outdated} to review${publishing}`
  return `Up to date${publishing}`
}

/** A language's flag, or its ID, as a preview's media. */
const flagMedias = new Map<string, ComponentType>()
function flagMedia(language: MarketLanguage): ComponentType {
  const key = `${language.id}:${language.icon ?? ''}`
  let Flag = flagMedias.get(key)
  if (!Flag) {
    Flag = function MarketsFlag() {
      return (
        <Text size={language.icon ? 3 : 1} align="center" weight="medium" style={{lineHeight: 1}}>
          {language.icon ?? language.id.toUpperCase()}
        </Text>
      )
    }
    flagMedias.set(key, Flag)
  }
  return Flag
}

/** The current language's flag, as the button's icon. */
const flagIcons = new Map<string, ComponentType>()
function flagIcon(icon: string): ComponentType {
  let Flag = flagIcons.get(icon)
  if (!Flag) {
    Flag = function MarketsFlagIcon() {
      return <span style={{fontSize: '1.15em', lineHeight: 1}}>{icon}</span>
    }
    flagIcons.set(icon, Flag)
  }
  return Flag
}

/** The document's own title in one language, from the Studio's preview store. */
function useDocumentTitle(id: string | undefined, type: string) {
  const schemaType = useSchema().get(type)
  const previewStore = useDocumentPreviewStore()
  const [title, setTitle] = useState<string>()
  useEffect(() => {
    if (!id || !schemaType) return undefined
    const subscription = previewStore
      .observeForPreview({_id: id, _type: type}, schemaType, {perspective: ['drafts']})
      .subscribe((prepared) => {
        const value = prepared.snapshot as {title?: unknown} | null
        setTitle(typeof value?.title === 'string' ? value.title : undefined)
      })
    return () => subscription.unsubscribe()
  }, [previewStore, schemaType, id, type])
  return title
}

function LanguageRow({
  language,
  document,
  type,
  status,
  current,
  onPick,
}: {
  language: MarketLanguage
  document: LanguageDocument | undefined
  type: string
  status: string
  current: boolean
  onPick: () => void
}) {
  const title = useDocumentTitle(document?.id, type)
  return (
    <MenuItem padding={1} selected={current} disabled={!document} onClick={onPick}>
      <DefaultPreview
        layout="default"
        title={title ?? language.title}
        subtitle={title ? `${language.title} · ${status}` : status}
        media={flagMedia(language) as ComponentProps<typeof DefaultPreview>['media']}
      />
    </MenuItem>
  )
}

/**
 * The document header's language picker: one row per language, drawn like a document list row
 * (the document's title, the language's flag) with its publishing state and whether it needs
 * review. Choosing one opens that language's document in the same pane and switches the Studio's
 * lists to it.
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
  const currentLanguage = languages.find(({id}) => id === current)
  const sourceTitle = languages.find(({id}) => id === sourceLanguage)?.title ?? sourceLanguage

  return (
    <MenuButton
      id={`markets-language-${documentId}`}
      button={
        <Button
          mode="bleed"
          icon={currentLanguage?.icon ? flagIcon(currentLanguage.icon) : EarthGlobeIcon}
          iconRight={ChevronDownIcon}
          text={currentLanguage?.title ?? current}
          fontSize={1}
          padding={2}
        />
      }
      menu={
        <Menu style={{minWidth: 300}}>
          <Box paddingX={3} paddingTop={2} paddingBottom={1}>
            <Label size={0} muted>
              Languages
            </Label>
          </Box>
          {members ? (
            languages.map((language) => {
              const document = members.get(language.id)
              return (
                <LanguageRow
                  key={language.id}
                  language={language}
                  document={document}
                  type={type}
                  status={statusText(language.id, sourceLanguage, sourceTitle, document)}
                  current={language.id === current}
                  onPick={() => {
                    if (!document) return
                    setMarketLanguage(language.id)
                    if (openedById && document.id !== documentId) replaceCurrent({id: document.id})
                  }}
                />
              )
            })
          ) : (
            <Flex justify="center" padding={3}>
              <Spinner muted />
            </Flex>
          )}
        </Menu>
      }
      popover={{portal: true, placement: 'bottom-end'}}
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
