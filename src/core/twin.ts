import {isSyncedType, resolveMarkets, type MarketsConfig} from './config'

/**
 * A document the Function keeps in step with its source: a synced type in a language other than
 * the source language.
 */
export function isTwin(config: MarketsConfig, document: unknown): boolean {
  if (!document || typeof document !== 'object') return false
  const {languageField, sourceLanguage} = resolveMarkets(config)
  const {_type} = document as {_type?: unknown}
  const language = (document as Record<string, unknown>)[languageField]
  return isSyncedType(config, _type) && typeof language === 'string' && language !== sourceLanguage
}
