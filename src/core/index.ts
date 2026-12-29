/**
 * `sanity-plugin-markets/core`: the parts every runtime shares. No Studio, React or Node imports,
 * so a frontend, a Worker, a Sanity Function and the Studio can all use it.
 */

export {
  defaultTwinId,
  defineMarkets,
  isSyncedType,
  languageOf,
  languageTitle,
  resolveMarkets,
  singletonDefinitionId,
  singletonDocumentId,
  type FieldRole,
  type MachineTranslationConfig,
  type MarketLanguage,
  type MarketSingleton,
  type MarketsConfig,
  type MarketsConfigWithPolicy,
  type ResolvedMarketsConfig,
} from './config'
export {marketsFunctionEvent} from './event'
export {arePatchesAllowed, isPatchAllowed, structureOf, type GuardPatch} from './guard'
export {
  createDocumentPaths,
  marketsLocalization,
  type DocumentPath,
  type DocumentPathsOptions,
  type MarketsLocalization,
} from './paths'
export {
  fieldRole,
  isAdaptNode,
  nodeAt,
  resolveNode,
  type FieldRoleInTwin,
  type FormPathSegment,
  type Policy,
  type PolicyNode,
} from './policy'
export {GROUP_ID, inLanguage, sameGroup, twinQuery, TWINS_QUERY} from './queries'
export {
  adaptEntryFor,
  collectRefs,
  entryFor,
  entryState,
  fieldState,
  getAt,
  hash,
  isOutdated,
  machineEntryFor,
  pathToString,
  plainText,
  shapeHash,
  shapeOf,
  stableStringify,
  stringToPath,
  syncTwin,
  SYSTEM_FIELDS,
  topLevelDiff,
  type FieldEntry,
  type FieldState,
  type I18nState,
  type PathSegment,
  type SyncDocument,
  type SyncOptions,
  type SyncResult,
} from './sync'
export {
  agentTranslator,
  pieces,
  translateFields,
  translateLanguage,
  withPieces,
  type AgentTranslatorOptions,
  type TranslateItem,
  type TranslateLanguage,
  type Translator,
} from './translate'
export {isTwin} from './twin'
