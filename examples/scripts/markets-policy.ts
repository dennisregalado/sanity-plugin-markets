/**
 * Regenerates the field policy after a schema change:
 *
 *   sanity schema extract && node scripts/markets-policy.ts
 */
import {writePolicy} from 'sanity-plugin-markets/policy'

import config from '../markets.config'

const policy = await writePolicy(config, {
  schema: 'schema.json',
  out: 'functions/markets-sync/policy.ts',
})
process.stdout.write(`markets: policy for ${Object.keys(policy.documents).join(', ')}\n`)
