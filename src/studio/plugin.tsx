import {
  definePlugin,
  type DocumentActionComponent,
  type DocumentActionProps,
  type PluginOptions,
} from 'sanity'

import {isSyncedType, resolveMarkets, type MarketsConfigWithPolicy} from '../core/config'
import {registerMarkets} from './language'
import {languagePickerFor} from './LanguagePicker'
import {createMarketComponents} from './MarketField'
import {withMarkets} from './schema'
import {marketSingletonDefinitions} from './singletons'

/** Actions that would break a twin's link to its source: twins are deleted and made with it. */
export const TWIN_HIDDEN_ACTIONS: ReadonlySet<string> = new Set([
  'delete',
  'duplicate',
  'unpublish',
])

type TwinLike = {i18n?: {source?: {_ref?: string}}} | null | undefined

const isTwinDocument = ({draft, published}: DocumentActionProps) =>
  Boolean((published as TwinLike)?.i18n?.source?._ref ?? (draft as TwinLike)?.i18n?.source?._ref)

/** The same action, gone on twins. It still runs (its hooks keep their order), then hides. */
export function hiddenOnTwins(action: DocumentActionComponent): DocumentActionComponent {
  const wrapped: DocumentActionComponent = (props) => {
    const description = action(props)
    return isTwinDocument(props) ? null : description
  }
  wrapped.action = action.action
  wrapped.displayName = `MarketsHiddenOnTwins(${action.displayName ?? action.action ?? 'action'})`
  return wrapped
}

const plugin = definePlugin<MarketsConfigWithPolicy>((options) => {
  const config = resolveMarkets(options)
  const {MarketField, MarketInput, MarketItem} = createMarketComponents(options)
  const singletonTypes = new Set(config.singletons.map(({type}) => type))

  return {
    name: 'sanity-plugin-markets',
    schema: {
      types: (prev) => prev.map((definition) => withMarkets(options, definition)),
      // Per-language singletons are made by their fixed IDs, never from a template.
      templates: (prev) => prev.filter((template) => !singletonTypes.has(template.schemaType)),
    },
    form: {
      components: {field: MarketField, input: MarketInput, item: MarketItem},
    },
    document: {
      singletons: (prev) => [...prev, ...marketSingletonDefinitions(options)],
      unstable_languageFilter: (prev, {documentId, schemaType}) =>
        isSyncedType(options, schemaType) && documentId
          ? [...prev, languagePickerFor(options, documentId.replace(/^drafts\./, ''), schemaType)]
          : prev,
      actions: (prev, {schemaType}) =>
        isSyncedType(options, schemaType)
          ? prev.map((action) =>
              action.action && TWIN_HIDDEN_ACTIONS.has(action.action)
                ? hiddenOnTwins(action)
                : action,
            )
          : prev,
    },
  }
})

/**
 * Markets for the Studio. Synced types get the language field and the `i18n` state field; the
 * document header gets the language picker; twins get field states, a locked structure, and no
 * delete, duplicate or unpublish. Per-language singletons are registered as Studio singletons.
 *
 * ```ts
 * import {markets} from 'sanity-plugin-markets'
 * import config from './markets.config'
 * import {POLICY} from './functions/markets-sync/policy'
 *
 * plugins: [markets({...config, policy: POLICY})]
 * ```
 */
export function markets(options: MarketsConfigWithPolicy): PluginOptions {
  registerMarkets(options)
  return plugin(options)
}
