/**
 * Moves translations from @sanity/document-internationalization to Markets. Export the dataset
 * first. Reports only; pass --apply to write.
 *
 *   sanity exec scripts/migrate.ts --with-user-token
 *   sanity exec scripts/migrate.ts --with-user-token -- --apply
 */
import {migrateFromDocumentInternationalization} from 'sanity-plugin-markets/migrate'
import {getCliClient} from 'sanity/cli'

import {POLICY} from '../functions/markets-sync/policy'
import config from '../markets.config'

const result = await migrateFromDocumentInternationalization(
  getCliClient({apiVersion: '2026-06-02'}),
  {
    ...config,
    policy: POLICY,
    apply: process.argv.includes('--apply'),
  },
)
if (result.failed.length) process.exitCode = 1
