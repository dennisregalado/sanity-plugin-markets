import {createClient, type SanityClient} from '@sanity/client'
import {documentEventHandler} from '@sanity/functions'

import type {MarketsConfigWithPolicy} from '../core/config'
import {resolveMarkets} from '../core/config'
import {agentTranslator, type Translator} from '../core/translate'
import {deleteTwins, syncAll} from './run'

export type MarketsHandlerOptions = MarketsConfigWithPolicy & {
  /**
   * The machine translator. Defaults to Sanity Agent Actions when `machineTranslation` is on; pass
   * your own to use another service.
   */
  translator?: Translator
  /** API version for reads and writes. Agent Actions always use `vX`. */
  apiVersion?: string
  /** Where reports go. Defaults to `console.log`. */
  log?: (message: string) => void
}

type EventData = {_id: string; _type: string; operation?: 'create' | 'update' | 'delete'}

/** The translator for a config: the given one, Agent Actions, or none. */
export function translatorFor(
  options: Pick<MarketsHandlerOptions, 'translator' | 'machineTranslation'>,
  client: SanityClient,
): Translator | undefined {
  if (options.translator) return options.translator
  return options.machineTranslation
    ? agentTranslator(client, options.machineTranslation)
    : undefined
}

/**
 * The sync Function's handler: `export const handler = createMarketsHandler({...config, policy})`
 * in the Function's `index.ts`. On publish of a source document it creates or updates its twin in
 * every other language; on delete, it deletes them. Local runs (`sanity functions test`) are dry
 * runs and translate nothing.
 */
export function createMarketsHandler(options: MarketsHandlerOptions) {
  resolveMarkets(options)
  // A Function's logs are its stdout: the default reporter is meant to print.
  // oxlint-disable-next-line no-console -- see above
  const log = options.log ?? ((message: string) => console.info(message))

  return documentEventHandler(async ({context, event}) => {
    const data = event.data as EventData
    const client = createClient({
      ...context.clientOptions,
      useCdn: false,
      apiVersion: options.apiVersion ?? '2026-06-02',
      // Twins' drafts are read and patched too.
      perspective: 'raw',
    })
    const dryRun = Boolean(context.local)
    const suffix = dryRun ? ' (dry run)' : ''

    // A source that is gone (deleted or unpublished) takes its twins with it. The event's
    // `operation` isn't always set, so a missing source counts as a delete too.
    const source = data.operation === 'delete' ? null : await client.getDocument(data._id)
    if (!source) {
      const ids = await deleteTwins(client, data._id, {dryRun})
      log(`markets: ${data._id} gone${suffix}; twins ${ids.join(', ') || 'none'}`)
      return
    }
    const reports = await syncAll(client, source, {
      config: options,
      policy: options.policy,
      translator: translatorFor(options, client),
      dryRun,
    })
    log(`markets: ${data._id}${suffix} ${JSON.stringify(reports)}`)
  })
}
