import {resolveMarkets, type MarketsConfig} from './config'

/**
 * The event of the sync Function, for `defineDocumentFunction` in `sanity.blueprint.ts`: create,
 * update and delete of published source documents of the synced types. Its filter only matches
 * the source language, and the Function only writes twins, so it can't trigger itself.
 */
export function marketsFunctionEvent(config: MarketsConfig) {
  const {types, languageField, sourceLanguage} = resolveMarkets(config)
  return {
    on: ['create', 'update', 'delete'] as ['create', 'update', 'delete'],
    filter: `_type in ${JSON.stringify(types)} && ${languageField} == ${JSON.stringify(sourceLanguage)}`,
    projection: '{_id, _type, "operation": delta::operation()}' as `{${string}}`,
  }
}
