import {defineConfig} from 'sanity'
import {markets} from 'sanity-plugin-markets'
import {structureTool} from 'sanity/structure'

import {POLICY} from './functions/markets-sync/policy'
import config from './markets.config'
import {structure} from './structure'

export default defineConfig({
  projectId: 'your-project-id',
  dataset: 'production',
  plugins: [structureTool({structure}), markets({...config, policy: POLICY})],
  schema: {
    types: [
      {
        name: 'page',
        type: 'document',
        fields: [
          {name: 'title', type: 'string'},
          {name: 'slug', type: 'slug'},
          {name: 'body', type: 'array', of: [{type: 'block'}]},
        ],
      },
      {
        name: 'article',
        type: 'document',
        fields: [
          {name: 'title', type: 'string'},
          {name: 'slug', type: 'slug'},
          {name: 'cover', type: 'image', fields: [{name: 'alt', type: 'string'}]},
        ],
      },
      {
        name: 'settings',
        type: 'document',
        fields: [
          {name: 'siteName', type: 'string'},
          {name: 'contactEmail', type: 'string'},
          {name: 'homepage', type: 'reference', to: [{type: 'page'}]},
        ],
      },
    ],
  },
})
