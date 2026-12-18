import type {SingletonDefinition} from 'sanity'

import {
  resolveMarkets,
  singletonDefinitionId,
  singletonDocumentId,
  type MarketsConfig,
} from '../core/config'

/**
 * One native Studio singleton per configured singleton and language: definition `settings.fr`,
 * document `settings-fr`, starting in its language. The plugin registers them.
 */
export function marketSingletonDefinitions(config: MarketsConfig): SingletonDefinition[] {
  const {singletons, languages, languageField} = resolveMarkets(config)
  return singletons.flatMap(({id, type, title}) =>
    languages.map((language) => ({
      id: singletonDefinitionId(id, language.id),
      documentId: singletonDocumentId(id, language.id),
      schemaType: type,
      title: `${title} (${language.title})`,
      initialValue: {[languageField]: language.id},
    })),
  )
}
