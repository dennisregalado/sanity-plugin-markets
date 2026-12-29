/**
 * `sanity-plugin-markets/migrate`: moves translations made with `@sanity/document-internationalization`
 * (or a fork of it) to Markets. Run it once per dataset, from a script with a client that can write
 * (`sanity exec --with-user-token`), after a dataset export. It only reports unless `apply` is set.
 *
 * 1. Each translation listed in a `translation.metadata` document (or the metadata type and field
 *    the options name) becomes a twin of its source: it keeps its ID and gets `i18n.source`. Array
 *    keys are matched to the source's where the arrays hold the same item types in the same order,
 *    so translated text lands on the right item.
 * 2. Every published source document is synced, twice (the second pass maps references to twins
 *    the first one made). Text that differs from the source is kept as translated, and adapt
 *    fields that differ from it are kept as the market's overrides.
 * 3. The metadata documents are deleted, unless a sync failed.
 */

import type {SanityClient} from '@sanity/client'

import {resolveMarkets, type MarketsConfigWithPolicy} from '../core/config'
import type {I18nState} from '../core/sync'
import type {Translator} from '../core/translate'
import {translatorFor} from '../function/handler'
import {syncAll, type SourceDocument} from '../function/run'

type Doc = SourceDocument & {i18n?: I18nState} & Record<string, unknown>

/** A metadata entry: one language's document of a group. */
export type MetadataEntry = {language?: string; _key?: string; value?: {_ref?: string}}

/**
 * A `translation.metadata` document, as `findPairs` reads it. Other metadata shapes are read into
 * this one (`metadataType`, `metadataField`).
 */
export type TranslationMetadata = {
  _id: string
  translations?: MetadataEntry[]
}

export type MigrationPair = {source: string; twin: string; language: string}

/**
 * The language of a metadata entry: `languageKey` if given, else `language`, else `_key`
 * (`@sanity/document-internationalization` keys its entries by language, and some forks store no
 * `language`).
 */
const entryLanguage = (entry: MetadataEntry, languageKey?: string): string | undefined => {
  const value = languageKey
    ? (entry as Record<string, unknown>)[languageKey]
    : (entry.language ?? entry._key)
  return typeof value === 'string' && value ? value : undefined
}

/**
 * The source–twin pairs in the metadata documents, and notes on what is left alone. `exists`
 * says whether a document (published or draft) exists. `languageKey` is the entry field that holds
 * the language; by default `language`, else `_key`.
 */
export function findPairs(
  metas: TranslationMetadata[],
  options: {
    sourceLanguage: string
    targetLanguages: string[]
    exists: (id: string) => boolean
    languageKey?: string
  },
): {pairs: MigrationPair[]; notes: string[]} {
  const pairs: MigrationPair[] = []
  const notes: string[] = []
  for (const meta of metas) {
    const entries = (meta.translations ?? []).flatMap((entry) => {
      const language = entryLanguage(entry, options.languageKey)
      return entry.value?._ref && language ? [{language, twin: entry.value._ref}] : []
    })
    const source = entries.find((entry) => entry.language === options.sourceLanguage)?.twin
    if (!source || !options.exists(source)) {
      notes.push(`${meta._id}: no ${options.sourceLanguage} document; nothing to link`)
      continue
    }
    for (const entry of entries) {
      const {language} = entry
      const {twin} = entry
      if (language === options.sourceLanguage) continue
      if (!options.targetLanguages.includes(language)) {
        notes.push(`${twin}: ${language} isn't a configured language; left as is`)
      } else if (!options.exists(twin)) {
        notes.push(`${meta._id}: ${language} translation ${twin} doesn't exist`)
      } else if (pairs.some((pair) => pair.source === source && pair.language === language)) {
        notes.push(`${twin}: a second ${language} translation of ${source}; left as is`)
      } else {
        pairs.push({source, twin, language})
      }
    }
  }
  return {pairs, notes}
}

/**
 * `twin` with its array keys matched to `source`'s, where an array has the same item types in the
 * same order. Nested arrays too.
 */
export function alignKeys(twin: unknown, source: unknown): {value: unknown; changed: boolean} {
  if (Array.isArray(twin) && Array.isArray(source)) {
    const typeOf = (item: unknown) => (item as {_type?: string} | null)?._type
    const keyOf = (item: unknown) => (item as {_key?: string} | null)?._key
    const sameShape =
      twin.length === source.length &&
      twin.every((item, index) => typeOf(item) === typeOf(source[index]))
    let changed = false
    const value = twin.map((item, index) => {
      const match = sameShape ? source[index] : source.find((other) => keyOf(other) === keyOf(item))
      const inner = alignKeys(item, match)
      let next = inner.value as Record<string, unknown>
      changed ||= inner.changed
      const key = keyOf(match)
      if (sameShape && key && next && typeof next === 'object' && next._key !== key) {
        next = {...next, _key: key}
        changed = true
      }
      return next
    })
    return {value, changed}
  }
  if (
    twin &&
    source &&
    typeof twin === 'object' &&
    typeof source === 'object' &&
    !Array.isArray(twin)
  ) {
    let changed = false
    const value: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(twin)) {
      const inner = alignKeys(child, (source as Record<string, unknown>)[key])
      value[key] = inner.value
      changed ||= inner.changed
    }
    return {value, changed}
  }
  return {value: twin, changed: false}
}

export type MigrateOptions = MarketsConfigWithPolicy & {
  /** Write. Without it, the migration only reports. */
  apply?: boolean
  /** The metadata document type that groups a document's languages. Defaults to `translation.metadata`. */
  metadataType?: string
  /** Its array of `{_key, value}` entries, one per language. Defaults to `translations`. */
  metadataField?: string
  /** The entry field that holds the language. Defaults to `language`, else the entry's `_key`. */
  metadataLanguageKey?: string
  translator?: Translator
  /** Sources synced at once. Defaults to 4. */
  concurrency?: number
  log?: (message: string) => void
}

export type MigrateResult = {
  pairs: MigrationPair[]
  notes: string[]
  /** Sources that failed to sync; their metadata documents are kept, and a rerun finishes them. */
  failed: string[]
}

/** Runs the migration. See the module's description. */
export async function migrateFromDocumentInternationalization(
  rawClient: SanityClient,
  options: MigrateOptions,
): Promise<MigrateResult> {
  const config = resolveMarkets(options)
  // The report is the script's output.
  // oxlint-disable-next-line no-console -- see above
  const log = options.log ?? ((message: string) => console.info(message))
  const client = rawClient.withConfig({perspective: 'raw', useCdn: false})
  const published = (id: string) => id.replace(/^drafts\./, '')

  const metadataType = options.metadataType ?? 'translation.metadata'
  const metadataField = options.metadataField ?? 'translations'
  const [metas, docs] = await Promise.all([
    client
      .fetch<Record<string, unknown>[]>(`*[_type == $metadataType]`, {metadataType})
      .then((rows) =>
        rows.map((row): TranslationMetadata => ({
          _id: String(row._id),
          translations: Array.isArray(row[metadataField])
            ? (row[metadataField] as MetadataEntry[])
            : [],
        })),
      ),
    client.fetch<Doc[]>(`*[_type in $types && !(_id in path("versions.**"))]`, {
      types: config.types,
    }),
  ])
  const byId = new Map(docs.map((doc) => [doc._id, doc]))
  const versions = (id: string) =>
    [byId.get(id), byId.get(`drafts.${id}`)].filter((doc): doc is Doc => Boolean(doc))

  const {pairs, notes} = findPairs(metas, {
    sourceLanguage: config.sourceLanguage,
    targetLanguages: config.targetLanguages,
    exists: (id) => versions(id).length > 0,
    languageKey: options.metadataLanguageKey,
  })
  const linked = new Set(pairs.map((pair) => pair.twin))
  for (const doc of docs) {
    const language = doc[config.languageField]
    if (
      language === config.sourceLanguage ||
      linked.has(published(doc._id)) ||
      doc.i18n?.source?._ref
    )
      continue
    notes.push(
      `${doc._id} (${doc._type}, ${typeof language === 'string' ? language : 'no language'}): no source; left as is`,
    )
  }

  const sources = docs.filter(
    (doc) =>
      doc[config.languageField] === config.sourceLanguage &&
      !doc._id.startsWith('drafts.') &&
      !doc.i18n?.source,
  )
  log(
    `markets migrate: ${pairs.length} translations to link, ${sources.length} ${config.sourceLanguage} documents to sync, ${metas.length} metadata documents` +
      (options.apply ? '' : ' (report only)'),
  )
  for (const note of notes) log(`  ${note}`)
  if (!options.apply) return {pairs, notes, failed: []}

  const linking = client.transaction()
  for (const pair of pairs) {
    const source = byId.get(pair.source)!
    for (const twin of versions(pair.twin)) {
      const {value, changed} = alignKeys(twin, source)
      if (twin.i18n?.source?._ref === pair.source && !changed) continue
      const set: Record<string, unknown> = {
        'i18n.source': {_type: 'reference', _ref: pair.source, _weak: true},
      }
      if (changed) {
        for (const [key, child] of Object.entries(value as Doc)) {
          if (!key.startsWith('_') && JSON.stringify(child) !== JSON.stringify(twin[key]))
            set[key] = child
        }
      }
      linking.patch(twin._id, (patch) =>
        patch
          .ifRevisionId(twin._rev!)
          .setIfMissing({i18n: {_type: 'i18n', fields: []}})
          .set(set),
      )
    }
  }
  await linking.commit({visibility: 'sync'})

  const translator = translatorFor(options, client)
  const failed: string[] = []
  const syncSources = async (label: string) => {
    log(`${label}: syncing ${sources.length} documents…`)
    failed.length = 0
    const queue = [...sources]
    await Promise.all(
      Array.from({length: options.concurrency ?? 4}, async () => {
        for (let source = queue.shift(); source; source = queue.shift()) {
          try {
            // oxlint-disable-next-line no-await-in-loop -- a worker draining a shared queue
            const reports = await syncAll(client, source, {
              config: options,
              policy: options.policy,
              translator,
            })
            for (const report of reports) {
              if (!report.created && !report.patched.length) continue
              log(
                `  ${source._id} → ${report.twinId}: ${report.created ? 'created' : 'updated'}, ${report.translated.length} machine-translated`,
              )
            }
          } catch (error) {
            failed.push(`${source._id}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      }),
    )
  }
  await syncSources('Pass 1')
  // References to a twin made in pass 1 still point at the source: pass 2 maps them.
  if (!failed.length) await syncSources('Pass 2')
  if (failed.length) {
    log(`Not synced: ${failed.length}; metadata kept, rerun to finish`)
    return {pairs, notes, failed}
  }

  const cleanup = client.transaction()
  for (const meta of metas) cleanup.delete(meta._id)
  await cleanup.commit()
  log(`Deleted ${metas.length} ${metadataType} documents.`)
  return {pairs, notes, failed}
}
