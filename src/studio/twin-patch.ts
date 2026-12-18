/**
 * The field actions on a twin (Keep, Use source, Use machine translation). Each writes the field's
 * state and, optionally, its value, in the twin's draft (made from the published twin if there is
 * none), in one transaction: the form shows it as any other change, and the editor publishes it.
 */

import type {SanityClient} from 'sanity'

import type {MachineTranslationConfig} from '../core/config'
import {entryFor, getAt, machineEntryFor, type FieldEntry} from '../core/sync'
import {
  agentTranslator,
  translateFields,
  translateLanguage,
  type Translator,
} from '../core/translate'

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

/** "Keep": the translation is checked against today's source. */
export async function markReviewed(
  client: SanityClient,
  twinId: string,
  sourceId: string,
  entry: FieldEntry,
): Promise<void> {
  const source = await sourceValue(client, sourceId, entry.path)
  await patchTwinDraft(client, twinId, {
    [entryPath(entry)]: {...entryFor(entry.path, source), _key: entry._key},
  })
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
