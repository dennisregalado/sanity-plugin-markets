/**
 * The field actions on a twin (Keep, Use source, Use machine translation, Reset to source). Each
 * writes the field's
 * state and, optionally, its value, in the twin's draft (made from the published twin if there is
 * none), in one transaction: the form shows it as any other change, and the editor publishes it.
 */

import type {SanityClient} from 'sanity'

import {
  resolveMarkets,
  type MachineTranslationConfig,
  type MarketsConfigWithPolicy,
} from '../core/config'
import {
  collectRefs,
  entryFor,
  getAt,
  hash,
  machineEntryFor,
  stringToPath,
  syncTwin,
  type FieldEntry,
  type SyncDocument,
} from '../core/sync'
import {
  agentTranslator,
  translateFields,
  translateLanguage,
  type Translator,
} from '../core/translate'
import {referenceMap} from '../function/run'

const SYSTEM_FIELDS = ['_rev', '_updatedAt', '_createdAt', '_system']

async function patchTwinDraft(
  client: SanityClient,
  twinId: string,
  set: Record<string, unknown>,
  unset: string[] = [],
) {
  const publishedId = twinId.replace(/^drafts\./, '')
  const draftId = `drafts.${publishedId}`
  const published = await client.getDocument(publishedId)
  const transaction = client.transaction()
  if (published) {
    const copy: Record<string, unknown> = {...published, _id: draftId}
    for (const field of SYSTEM_FIELDS) delete copy[field]
    transaction.createIfNotExists(copy as {_id: string; _type: string})
  }
  transaction.patch(draftId, (patch) => patch.set(set).unset(unset))
  // Sync visibility: list previews refetch on a mutation only once queries can see it.
  await transaction.commit()
}

async function sourceValue(client: SanityClient, sourceId: string, path: string) {
  return getAt(await client.getDocument(sourceId), path)
}

const entryPath = (entry: FieldEntry) => `i18n.fields[_key=="${entry._key}"]`

/**
 * "Keep": the translation is checked against today's source. An adapt field stays overridden: only
 * the source it was checked against moves on.
 */
export async function markReviewed(
  client: SanityClient,
  twinId: string,
  sourceId: string,
  entry: FieldEntry,
): Promise<void> {
  const source = await sourceValue(client, sourceId, entry.path)
  await patchTwinDraft(client, twinId, {
    [entryPath(entry)]:
      entry.role === 'adapt'
        ? {...entry, sourceHash: hash(source), outdated: false}
        : {...entryFor(entry.path, source), _key: entry._key},
  })
}

/** Whether `path` is `parent` or inside it. */
const isUnder = (path: string, parent: string) =>
  path === parent || path.startsWith(`${parent}.`) || path.startsWith(`${parent}[`)

/** A copy of `document` without the value at `path`. */
function without(document: SyncDocument, path: string): SyncDocument {
  const copy = structuredClone(document)
  const segments = stringToPath(path)
  const last = segments.pop()
  const parent = getAt(copy, segments)
  if (typeof last === 'string' && parent && typeof parent === 'object' && !Array.isArray(parent)) {
    delete (parent as Record<string, unknown>)[last]
  } else if (last && typeof last === 'object' && Array.isArray(parent)) {
    const index = parent.findIndex((item) => (item as {_key?: string})?._key === last._key)
    if (index >= 0) parent.splice(index, 1)
  }
  return copy
}

/**
 * "Reset to source" on an adapt field: the market's override is dropped, and the field follows the
 * source again, written as the sync writes it (references mapped to this language's twins, text
 * inside following the source until it is translated again).
 */
export async function resetToSource(
  client: SanityClient,
  twinId: string,
  sourceId: string,
  entry: FieldEntry,
  options: MarketsConfigWithPolicy,
): Promise<void> {
  const {languageField, keepReferencesIn} = resolveMarkets(options)
  const publishedId = twinId.replace(/^drafts\./, '')
  const [source, draft, published] = await Promise.all([
    client.getDocument<SyncDocument & {_id: string}>(sourceId),
    client.getDocument<SyncDocument & {_id: string}>(`drafts.${publishedId}`),
    client.getDocument<SyncDocument & {_id: string}>(publishedId),
  ])
  const twin = draft ?? published
  const language = twin?.[languageField]
  if (!source || !twin || typeof language !== 'string') {
    throw new Error('The source document or this one could not be read.')
  }
  const map = await referenceMap(
    client,
    [...collectRefs(getAt(source, entry.path), keepReferencesIn)],
    language,
    languageField,
  )
  // Without the value and the state at and under the path, the sync writes it from the source.
  const kept = (twin.i18n?.fields ?? []).filter((field) => !isUnder(field.path, entry.path))
  const cleared = without({...twin, i18n: twin.i18n && {...twin.i18n, fields: kept}}, entry.path)
  const {document} = syncTwin(options.policy, source, cleared, {
    language,
    id: publishedId,
    languageField,
    keepReferencesIn,
    mapRef: (id) => map.get(id) ?? id,
  })
  const value = getAt(document, entry.path)
  const fields = [
    ...kept,
    ...(document.i18n?.fields ?? []).filter((field) => isUnder(field.path, entry.path)),
  ]
  if (value === undefined)
    await patchTwinDraft(client, twinId, {'i18n.fields': fields}, [entry.path])
  else await patchTwinDraft(client, twinId, {[entry.path]: value, 'i18n.fields': fields})
}

/** "Use <source language>": the field follows the source again. */
export async function revertToSource(
  client: SanityClient,
  twinId: string,
  sourceId: string,
  entry: FieldEntry,
): Promise<void> {
  const source = await sourceValue(client, sourceId, entry.path)
  const state = {[entryPath(entry)]: {...entryFor(entry.path, source), _key: entry._key}}
  if (source === undefined) await patchTwinDraft(client, twinId, state, [entry.path])
  else await patchTwinDraft(client, twinId, {[entry.path]: source, ...state})
}

/**
 * "Use machine translation": the field follows the source again, as a machine translation of it,
 * the same the sync writes.
 */
export async function applyMachineTranslation(
  client: SanityClient,
  twinId: string,
  sourceId: string,
  entry: FieldEntry,
  languages: {source: string; target: string},
  options: {machineTranslation: MachineTranslationConfig; translator?: Translator},
): Promise<void> {
  const source = await sourceValue(client, sourceId, entry.path)
  if (source === undefined) {
    await revertToSource(client, twinId, sourceId, entry)
    return
  }
  const translated = await translateFields(
    new Map([[entry.path, source]]),
    options.translator ?? agentTranslator(client, options.machineTranslation),
    translateLanguage(languages.source),
    translateLanguage(languages.target),
  )
  const value = translated.get(entry.path)
  if (value === undefined) throw new Error('The translation service returned nothing.')
  await patchTwinDraft(client, twinId, {
    [entry.path]: value,
    [entryPath(entry)]: {...machineEntryFor(entry.path, source, value), _key: entry._key},
  })
}
