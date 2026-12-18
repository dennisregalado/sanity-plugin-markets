/**
 * Syncs one source document's twins. Used by the sync Function and by migrations. Reads and writes
 * through the client it is given, which must see drafts (`perspective: 'raw'`).
 */

import type {SanityClient} from '@sanity/client'

import {resolveMarkets, type MarketsConfig} from '../core/config'
import type {Policy} from '../core/policy'
import {collectRefs, syncTwin, topLevelDiff, type SyncDocument} from '../core/sync'
import {translateFields, translateLanguage, type Translator} from '../core/translate'

export type SourceDocument = SyncDocument & {_id: string; _type: string}

export type SyncReport = {
  language: string
  twinId: string
  created: boolean
  patched: string[]
  /** Paths given a machine translation. */
  translated: string[]
  /** Paths that wanted one and didn't get it (no translator, a dry run, or a failure). */
  untranslated: string[]
}

export type SyncContext = {
  config: MarketsConfig
  policy: Policy
  /** Machine-translates the text a twin follows. Without it, twins follow the source itself. */
  translator?: Translator
  /** Reads, and reports what it would write, without writing. */
  dryRun?: boolean
}

/**
 * Source IDs → their published twins in `language`. A twin that is only a draft isn't mapped: a
 * reference to it would point at a document that doesn't exist yet, and the write would be
 * rejected. Its references keep the source document until it is published.
 */
export async function referenceMap(
  client: SanityClient,
  ids: string[],
  language: string,
  languageField = 'language',
): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await client.fetch<{from: string; to: string}[]>(
    `*[i18n.source._ref in $ids && ${languageField} == $language && !(_id in path("drafts.**"))]{
      "from": i18n.source._ref, "to": _id
    }`,
    {ids, language},
  )
  if (!rows.length) return new Map()
  const published = new Set(
    await client.fetch<string[]>(`*[_id in $ids]._id`, {ids: rows.map(({to}) => to)}),
  )
  return new Map(rows.filter(({to}) => published.has(to)).map(({from, to}) => [from, to]))
}

/**
 * The existing twin's published ID in `language`, if any: published, or a draft that was never
 * published (its published twin is then made from the source, and the draft stays for its editor).
 */
export async function findTwinId(
  client: SanityClient,
  source: SourceDocument,
  language: string,
  languageField = 'language',
): Promise<string | null> {
  const id = await client.fetch<string | null>(
    `*[_type == $type && ${languageField} == $language && i18n.source._ref == $id] | order((_id in path("drafts.**")) asc)[0]._id`,
    {type: source._type, language, id: source._id},
  )
  return id?.replace(/^drafts\./, '') ?? null
}

export type SyncLanguageOptions = {
  /** For a new twin: start from this document (a legacy translation), so its text counts as translated. */
  seed?: SyncDocument
}

/**
 * Writes `source`'s twin in one language: the published twin, and its draft when there is one.
 * With a translator, the text they follow is machine-translated first, once for both.
 */
export async function syncLanguage(
  client: SanityClient,
  source: SourceDocument,
  language: string,
  context: SyncContext,
  options: SyncLanguageOptions = {},
): Promise<SyncReport> {
  const config = resolveMarkets(context.config)
  const {languageField, keepReferencesIn} = config
  const id =
    (await findTwinId(client, source, language, languageField)) ??
    config.twinId(source._id, language)
  const map = await referenceMap(
    client,
    [...collectRefs(source, keepReferencesIn)],
    language,
    languageField,
  )
  const mapRef = (ref: string) => map.get(ref) ?? ref

  const [published, draft] = await Promise.all([
    client.getDocument<SourceDocument>(id),
    client.getDocument<SourceDocument>(`drafts.${id}`),
  ])
  const base = published ?? (options.seed ? {...options.seed, _id: id, i18n: undefined} : undefined)

  const common = {language, languageField, mapRef, keepReferencesIn}
  const plan = (machine?: ReadonlyMap<string, unknown>) => ({
    next: syncTwin(context.policy, source, base, {...common, id, machine}),
    // An open draft follows too, so publishing it never brings back stale shared content.
    nextDraft: draft
      ? syncTwin(context.policy, source, draft, {...common, id: draft._id, machine})
      : undefined,
  })

  let {next, nextDraft} = plan()
  const wanted = new Map([...next.wanted, ...(nextDraft?.wanted ?? [])])
  let translated = new Map<string, unknown>()
  if (wanted.size && context.translator && !context.dryRun) {
    translated = await translateFields(
      wanted,
      context.translator,
      translateLanguage(config.sourceLanguage),
      translateLanguage(language),
    )
    if (translated.size) ({next, nextDraft} = plan(translated))
  }

  const report: SyncReport = {
    language,
    twinId: id,
    created: false,
    patched: [],
    translated: [...translated.keys()],
    untranslated: [...wanted.keys()].filter((path) => !translated.has(path)),
  }
  const transaction = client.transaction()

  if (!published) {
    transaction.createIfNotExists(next.document as SourceDocument)
    report.created = true
  } else if (next.changed) {
    const {set, unset} = topLevelDiff(published, next.document)
    transaction.patch(id, (patch) => patch.ifRevisionId(published._rev).set(set).unset(unset))
    report.patched.push(id)
  }

  if (draft && nextDraft?.changed) {
    const {set, unset} = topLevelDiff(draft, nextDraft.document)
    transaction.patch(draft._id, (patch) => patch.ifRevisionId(draft._rev).set(set).unset(unset))
    report.patched.push(draft._id)
  }

  if (!context.dryRun && (report.created || report.patched.length)) await transaction.commit()
  return report
}

/** Syncs every target language. Retries a language once when its twin changed under it. */
export async function syncAll(
  client: SanityClient,
  source: SourceDocument,
  context: SyncContext,
): Promise<SyncReport[]> {
  const reports: SyncReport[] = []
  for (const language of resolveMarkets(context.config).targetLanguages) {
    // One language at a time: each run reads reference maps and twins the previous one may write.
    try {
      // oxlint-disable-next-line no-await-in-loop -- sequential on purpose, see above
      reports.push(await syncLanguage(client, source, language, context))
    } catch (error) {
      if ((error as {statusCode?: number}).statusCode !== 409) throw error
      // oxlint-disable-next-line no-await-in-loop -- the one retry after a revision conflict
      reports.push(await syncLanguage(client, source, language, context))
    }
  }
  return reports
}

/** Deletes every twin of a deleted source document, published and drafts. */
export async function deleteTwins(
  client: SanityClient,
  sourceId: string,
  options: {dryRun?: boolean} = {},
): Promise<string[]> {
  const ids = await client.fetch<string[]>(`*[i18n.source._ref == $id]._id`, {id: sourceId})
  if (!options.dryRun && ids.length) {
    const transaction = client.transaction()
    for (const id of ids) transaction.delete(id)
    await transaction.commit()
  }
  return ids
}
