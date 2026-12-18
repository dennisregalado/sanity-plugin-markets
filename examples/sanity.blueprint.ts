import {defineBlueprint, defineDocumentFunction} from '@sanity/blueprints'
import {marketsFunctionEvent} from 'sanity-plugin-markets/core'

import config from './markets.config'

export default defineBlueprint({
  resources: [
    defineDocumentFunction({
      name: 'markets-sync',
      src: './functions/markets-sync',
      memory: 1,
      timeout: 120,
      // Create, update and delete of published source-language documents of the synced types.
      event: marketsFunctionEvent(config),
    }),
  ],
})
