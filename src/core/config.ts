/**
 * The Markets configuration: one plain object, shared by the Studio plugin, the sync Function and
 * the policy generator. Keep it in a file with no imports of its own (`markets.config.ts`), so the
 * Function can bundle it.
 */

import type {Policy} from './policy'

/** A language documents can be read and edited in. */
export type MarketLanguage = {
  /** The value stored in each document's language field, e.g. `en` or `fr-CA`. */
  id: string
  /** Its name in the Studio, e.g. `English`. */
  title: string
  /** A flag or other short mark shown beside the name, e.g. `🇺🇸`. */
  icon?: string
  /**
   * The country this language is sold in, as an ISO 3166 code (`FR`), for the market pickers.
   * Defaults to the country of a flag `icon` (`🇫🇷` → `FR`).
   */
  country?: string
}

/**
 * How a field follows the source language in a twin. `adapt`: follows the source (its text
 * translatable inside) until a market overrides it, then it is the market's own, with a reset.
 */
export type FieldRole = 'text' | 'shared' | 'local' | 'adapt'

/** A per-language singleton: one document per language, with a fixed ID. */
export type MarketSingleton = {
  /** The singleton's ID stem: documents are `<id>-<language>`, definitions `<id>.<language>`. */
  id: string
  /** Its schema type. It must be one of `types`. */
  type: string
  title: string
}

export type MachineTranslationConfig = {
  /** How to translate: tone, regional variant, terms to prefer. */
  styleGuide?: string
  /** Phrases kept as they are in every language, such as brand and product names. */
  protectedPhrases?: string[]
}

export type MarketsConfig = {
  /** Every language, the source included. */
  languages: MarketLanguage[]
  /** The language editors create documents in. Defaults to the first of `languages`. */
  sourceLanguage?: string
  /** Document types that get a twin per language. */
  types: string[]
  /** The field that holds a document's language. Defaults to `language`. */
  languageField?: string
  /**
   * Roles the schema can't show, by `<type>.<field>` (one field of a type) or `<type>` (every use
   * of a named type). An email or a product code is a plain string, so it would be translated:
   * `{'settings.email': 'shared', note: 'shared'}`. `adapt` makes a field or array follow the
   * source until a market overrides it: `{'page.sections': 'adapt'}`.
   */
  fieldRoles?: Record<string, FieldRole>
  /**
   * Object types whose references are left pointing at the source document instead of its twin,
   * because the frontend resolves them per language itself (a link picker's `link`, say).
   */
  keepReferencesIn?: string[]
  /**
   * Machine-translate the text a twin follows, with Sanity Agent Actions or your own
   * `Translator`. Off by default: untranslated text then follows the source language as it is.
   */
  machineTranslation?: false | MachineTranslationConfig
  /** Per-language singletons, registered with the Studio by the plugin. */
  singletons?: MarketSingleton[]
  /**
   * The ID of a new twin. Defaults to `<sourceId>-<language>`, or, for a source ID that ends in
   * `-<sourceLanguage>` (a singleton), the same ID with the language swapped. Code never relies on
   * the pattern: twins are found by `i18n.source._ref`.
   */
  twinId?: (sourceId: string, language: string) => string
}

/** The configuration with its defaults filled in. */
export type ResolvedMarketsConfig = Omit<
  Required<MarketsConfig>,
  'machineTranslation' | 'twinId'
> & {
  machineTranslation: MachineTranslationConfig | false
  /** Every language but the source. */
  targetLanguages: string[]
  twinId: (sourceId: string, language: string) => string
}

/** Options for the parts that read the generated field policy: the Studio and the Function. */
export type MarketsConfigWithPolicy = MarketsConfig & {
  /** The field policy, generated from the schema by `generatePolicy`. */
  policy: Policy
}

/** Types the config for editors and keeps it a plain object. */
export function defineMarkets<T extends MarketsConfig>(config: T): T {
  return config
}

const resolved = new WeakMap<MarketsConfig, ResolvedMarketsConfig>()

/** Fills in the defaults and checks the config. Throws on a config that can't work. */
export function resolveMarkets(config: MarketsConfig): ResolvedMarketsConfig {
  const cached = resolved.get(config)
  if (cached) return cached

  const ids = config.languages.map((language) => language.id)
  if (!ids.length) throw new Error('markets: `languages` is empty')
  if (new Set(ids).size !== ids.length) throw new Error('markets: a language is listed twice')
  const sourceLanguage = config.sourceLanguage ?? ids[0]
  if (!ids.includes(sourceLanguage)) {
    throw new Error(`markets: the source language ${sourceLanguage} isn't one of \`languages\``)
  }
  for (const singleton of config.singletons ?? []) {
    if (!config.types.includes(singleton.type)) {
      throw new Error(
        `markets: singleton ${singleton.id} is a ${singleton.type}, not a synced type`,
      )
    }
  }

  const out: ResolvedMarketsConfig = {
    languages: config.languages,
    sourceLanguage,
    targetLanguages: ids.filter((id) => id !== sourceLanguage),
    types: config.types,
    languageField: config.languageField ?? 'language',
    fieldRoles: config.fieldRoles ?? {},
    keepReferencesIn: config.keepReferencesIn ?? [],
    machineTranslation: config.machineTranslation ?? false,
    singletons: config.singletons ?? [],
    twinId: config.twinId ?? ((id, language) => defaultTwinId(id, language, sourceLanguage)),
  }
  resolved.set(config, out)
  return out
}

/**
 * `<sourceId>-<language>`; a source ID ending in `-<sourceLanguage>` (a per-language singleton,
 * `settings-en`) gets its suffix swapped instead (`settings-fr`).
 */
export function defaultTwinId(sourceId: string, language: string, sourceLanguage: string): string {
  const id = sourceId.replace(/^drafts\./, '')
  const suffix = `-${sourceLanguage}`
  return id.endsWith(suffix) ? `${id.slice(0, -suffix.length)}-${language}` : `${id}-${language}`
}

/** Whether `type` is one of the synced document types. */
export function isSyncedType(config: MarketsConfig, type: unknown): type is string {
  return typeof type === 'string' && config.types.includes(type)
}

/** A language by ID. */
export function languageOf(config: MarketsConfig, id: string | undefined) {
  return config.languages.find((language) => language.id === id)
}

/** A language's name for labels, e.g. `English`; the ID itself if it isn't configured. */
export function languageTitle(config: MarketsConfig, id: string | undefined): string {
  return languageOf(config, id)?.title ?? id ?? ''
}

/** Fixed document ID of a per-language singleton, e.g. `settings-fr`. */
export const singletonDocumentId = (id: string, language: string) => `${id}-${language}`

/** Studio singleton definition ID of a per-language singleton, e.g. `settings.fr`. */
export const singletonDefinitionId = (id: string, language: string) => `${id}.${language}`
