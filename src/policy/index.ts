/**
 * `sanity-plugin-markets/policy`: generates the field policy from the schema extract. Runs in
 * Node or Bun, after `sanity schema extract`.
 */

import {readFile, writeFile} from 'node:fs/promises'

import type {MarketsConfig} from '../core/config'
import type {Policy} from '../core/policy'
import {
  generatePolicy,
  policyModule,
  type GeneratePolicyOptions,
  type SchemaEntry,
} from './generate'

export {
  generatePolicy,
  policyModule,
  type GeneratePolicyOptions,
  type SchemaEntry,
  type SchemaNode,
} from './generate'

export type WritePolicyOptions = GeneratePolicyOptions & {
  /** The schema extract, as `sanity schema extract` writes it. Defaults to `schema.json`. */
  schema?: string
  /** The TypeScript module to write, e.g. `functions/markets-sync/policy.ts`. */
  out: string
}

/**
 * Reads the schema extract, generates the policy of `config.types` and writes it as a module.
 * Returns the policy.
 */
export async function writePolicy(
  config: MarketsConfig,
  options: WritePolicyOptions,
): Promise<Policy> {
  const schema = JSON.parse(
    await readFile(options.schema ?? 'schema.json', 'utf8'),
  ) as SchemaEntry[]
  const policy = generatePolicy(schema, config, options)
  await writeFile(options.out, policyModule(policy))
  return policy
}
