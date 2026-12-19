import {ClockIcon} from '@sanity/icons/Clock'
import {DocumentsIcon} from '@sanity/icons/Documents'
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  from,
  isObservable,
  map,
  of,
  switchMap,
  type Observable,
} from 'rxjs'
import type {SortOrderingItem} from 'sanity'
import type {
  ComponentBuilder,
  DocumentListBuilder,
  MenuItem,
  StructureBuilder,
} from 'sanity/structure'

import {languageTitle, resolveMarkets, singletonDefinitionId} from '../core/config'
import {API_VERSION} from './api'
import {marketListFilter} from './filter'
import {activeMarkets, marketLanguage$} from './language'

/** Per list: whether it shows only the documents to review. Its menu toggles it. */
const reviewOnly = new Map<string, BehaviorSubject<boolean>>()
const reviewOnly$ = (id: string) => {
  let subject = reviewOnly.get(id)
  if (!subject) {
    subject = new BehaviorSubject(false)
    reviewOnly.set(id, subject)
  }
  return subject
}

/** What a market list shows, in one language: hand it to your own pane builder. */
export type MarketListPane = {
  id: string
  /** The list's title, with the language and "To review" when they apply. */
  title: string
  schemaType: string
  /** The language this pane lists. */
  language: string
  /** The GROQ filter: the type, the language, your `filter`, and "to review" when it's on. */
  filter: string
  /** `$type` and `$language`, for `filter`. */
  params: {type: string; language: string}
  /** Whether to offer the + button: only in the source language, and only if `create` is on. */
  create: boolean
  defaultOrdering?: SortOrderingItem[]
}

/** A pane a market list can show: a document list, or your own component. */
export type MarketListBuilder = DocumentListBuilder | ComponentBuilder

export type MarketListOptions = {
  /** Pane id, used in the URL. */
  id: string
  title: string
  /** The synced type listed. */
  schemaType: string
  /** Extra GROQ condition ANDed onto the type and language filter. Params: `$type`, `$language`. */
  filter?: string
  /** Show the + button in the source language. Twins are never created by hand. */
  create?: boolean
  defaultOrdering?: SortOrderingItem[]
  /**
   * Builds the pane, for a list that isn't a plain document list: rows pinned above the
   * documents, a custom component. Gets the filter, params and title for the current language.
   * Defaults to `S.documentTypeList`.
   */
  list?: (pane: MarketListPane) => MarketListBuilder | Observable<MarketListBuilder>
}

/** The methods a market list adds to the pane, which both kinds of builder have. */
type Pane = {
  canHandleIntent: (
    checker: (intentName: string, params: Record<string, unknown>) => boolean,
  ) => Pane
  menuItems: (items: MenuItem[]) => Pane
  getMenuItems: () => unknown[] | undefined
}

/** A plain document list of the pane's documents, like the Studio's own. */
function documentList(S: StructureBuilder, pane: MarketListPane): DocumentListBuilder {
  let list = S.documentTypeList(pane.schemaType)
    .id(pane.id)
    .title(pane.title)
    .apiVersion(API_VERSION)
    .filter(pane.filter)
    .params(pane.params)
  if (pane.defaultOrdering) list = list.defaultOrdering(pane.defaultOrdering)
  return pane.create ? list : list.initialValueTemplates([])
}

/**
 * A synced type's list in the Studio's language (picked in the document header): one list, never a
 * list per language. In other languages its menu narrows it to the documents with a field to
 * review. Use it as a list item's child.
 */
export function marketList(S: StructureBuilder, options: MarketListOptions) {
  const {id, title, schemaType, filter, create = true, defaultOrdering, list} = options
  const review$ = reviewOnly$(id)

  const reviewMenu = (only: boolean) =>
    S.menuItem()
      .id(`${id}-review-only`)
      .title(only ? 'Show all' : 'Show only to review')
      .icon(only ? DocumentsIcon : ClockIcon)
      .action(() => review$.next(!only))
      .serialize()

  const pane = ([language, only]: [string, boolean]) => {
    const config = resolveMarkets(activeMarkets())
    const isSource = language === config.sourceLanguage
    const review = !isSource && only
    const props: MarketListPane = {
      id,
      title: `${title}${isSource ? '' : ` · ${languageTitle(config, language)}`}${review ? ' · To review' : ''}`,
      schemaType,
      language,
      filter: marketListFilter({languageField: config.languageField, filter, review}),
      params: {type: schemaType, language},
      create: create && isSource,
      defaultOrdering,
    }
    const built = list ? list(props) : documentList(S, props)
    return (isObservable(built) ? built : of(built)).pipe(
      map((builder) => {
        const target = builder as unknown as Pane
        const menu = (target.getMenuItems() ?? []) as MenuItem[]
        return target
          .canHandleIntent(
            (intentName, params) =>
              (intentName === 'edit' || intentName === 'create') && params.type === schemaType,
          )
          .menuItems([
            ...menu,
            ...(isSource ? [] : [reviewMenu(only)]),
          ]) as unknown as MarketListBuilder
      }),
    )
  }

  return () =>
    combineLatest([marketLanguage$.pipe(distinctUntilChanged()), review$]).pipe(switchMap(pane))
}

/** A child that follows the Studio's language, e.g. that language's settings document. */
export function inMarketLanguage<T>(
  child: (language: string) => T | Promise<T>,
): () => Observable<T> {
  return () =>
    marketLanguage$.pipe(
      distinctUntilChanged(),
      switchMap((language) => from(Promise.resolve(child(language)))),
    )
}

/**
 * A per-language singleton's editor, in the Studio's language: `S.listItem().child(
 * marketSingleton(S, 'settings'))`. The singleton is one of the config's `singletons`.
 */
export function marketSingleton(S: StructureBuilder, id: string) {
  return inMarketLanguage((language) => S.document().singleton(singletonDefinitionId(id, language)))
}
