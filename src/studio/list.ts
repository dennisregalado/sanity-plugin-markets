import {ClockIcon} from '@sanity/icons/Clock'
import {DocumentsIcon} from '@sanity/icons/Documents'
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  from,
  map,
  switchMap,
  type Observable,
} from 'rxjs'
import {pinnedDocumentList, type PinnedDocumentListOptions} from 'sanity-plugin-pinned-list'
import type {ListItemBuilder, StructureBuilder} from 'sanity/structure'

import {languageTitle, resolveMarkets, singletonDefinitionId} from '../core/config'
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

export type MarketListOptions = Omit<
  PinnedDocumentListOptions,
  'filter' | 'params' | 'create' | 'pinned'
> & {
  /** Rows pinned above the documents, in the list's language (its landing page, a template…). */
  pinned?: (language: string) => ListItemBuilder[]
  /** Extra GROQ condition ANDed onto the type and language filter. Params: `$type`, `$language`. */
  filter?: string
  /** Show the + button in the source language. Twins are never created by hand. */
  create?: boolean
}

/**
 * A synced type's list in the Studio's language (picked in the document header): one list, never a
 * list per language. In other languages its menu narrows it to the documents with a field to
 * review. Use it as a list item's child.
 */
export function marketList(S: StructureBuilder, options: MarketListOptions) {
  const {id, title, schemaType, pinned, filter, create = true, ...rest} = options
  const review$ = reviewOnly$(id)

  const reviewMenu = (only: boolean) =>
    S.menuItem()
      .id(`${id}-review-only`)
      .title(only ? 'Show all' : 'Show only to review')
      .icon(only ? DocumentsIcon : ClockIcon)
      .action(() => review$.next(!only))
      .serialize()

  const list = ([language, only]: [string, boolean]) => {
    const config = resolveMarkets(activeMarkets())
    const isSource = language === config.sourceLanguage
    const review = !isSource && only
    return pinnedDocumentList(S, {
      ...rest,
      id,
      title: `${title}${isSource ? '' : ` · ${languageTitle(config, language)}`}${review ? ' · To review' : ''}`,
      schemaType,
      filter: marketListFilter({languageField: config.languageField, filter, review}),
      params: {language},
      pinned: pinned?.(language) ?? [],
      create: create && isSource,
    })().pipe(
      map((pane) =>
        pane
          .canHandleIntent(
            (intentName, params) =>
              (intentName === 'edit' || intentName === 'create') && params.type === schemaType,
          )
          .menuItems([...(pane.getMenuItems() ?? []), ...(isSource ? [] : [reviewMenu(only)])]),
      ),
    )
  }

  return () =>
    combineLatest([marketLanguage$.pipe(distinctUntilChanged()), review$]).pipe(switchMap(list))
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
