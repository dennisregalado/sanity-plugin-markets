/**
 * The field policy, generated from the schema extract (`sanity schema extract`): how each field of
 * a synced type follows the source language. A Function can't load the Studio schema, so the
 * policy is generated once and read by both the Function and the Studio.
 *
 * - `text`: free strings (no option list) and Portable Text.
 * - `local`: the language field, `i18n` and slugs: each language's own.
 * - `shared`: everything else (images, numbers, booleans, option strings, references, and strings
 *   named `url`).
 *
 * `fieldRoles` in the config overrides what the schema can't tell apart (an email is a string).
 * `adapt` there wraps the field's own node, `{adapt: node}`, so text inside it keeps its role.
 */

import {resolveMarkets, type FieldRole, type MarketsConfig} from '../core/config'
import type {Policy, PolicyNode} from '../core/policy'

/** A node of the schema extract (`schema.json`). */
export type SchemaNode = {
  type: string
  name?: string
  value?: SchemaNode | string
  of?: SchemaNode | SchemaNode[]
  attributes?: Record<string, {value: SchemaNode}>
  rest?: SchemaNode
}

/** A top-level entry of the schema extract. */
export type SchemaEntry = SchemaNode & {name: string}

export type GeneratePolicyOptions = {
  /** String fields with these names aren't prose: copied, never translated. Defaults to `url`. */
  sharedFieldNames?: string[]
  /** Named types that are each language's own. Defaults to `slug`. */
  localTypes?: string[]
}

const isShared = (node: PolicyNode) => node === 'shared'

/** The policy of `config.types`, from the schema extract. Throws for a type not in the schema. */
export function generatePolicy(
  schema: SchemaEntry[],
  config: MarketsConfig,
  options: GeneratePolicyOptions = {},
): Policy {
  const {types: syncedTypes, languageField, fieldRoles} = resolveMarkets(config)
  const sharedKeys = new Set(options.sharedFieldNames ?? ['url'])
  const localTypes = new Set(options.localTypes ?? ['slug'])
  const localKeys = new Set([languageField, 'i18n'])
  const byName = new Map(schema.map((entry) => [entry.name, entry]))

  const types: Record<string, PolicyNode> = {}
  const compiling = new Set<string>()
  const roleOf = (key: string): FieldRole | undefined => fieldRoles[key]

  /** `node` as an adapt field. */
  const adapt = (node: PolicyNode): PolicyNode => ({adapt: node})

  function named(name: string): PolicyNode {
    const role = roleOf(name)
    if (role === 'adapt') return adapt(namedNode(name))
    if (role) return role
    return namedNode(name)
  }

  function namedNode(name: string): PolicyNode {
    if (localTypes.has(name)) return 'local'
    if (name.endsWith('.reference')) return 'shared'
    if (name in types) return types[name] === 'shared' ? 'shared' : `#${name}`
    if (compiling.has(name)) return `#${name}`
    const entry = byName.get(name)
    if (!entry) return 'shared'
    compiling.add(name)
    const node = compile(entry.type === 'type' ? (entry.value as SchemaNode) : entry, name)
    compiling.delete(name)
    types[name] = node
    return node === 'shared' || node === 'text' || node === 'local' ? node : `#${name}`
  }

  function isPortableText(node: SchemaNode): boolean {
    const member = node.of as SchemaNode | undefined
    const choices = member?.type === 'union' ? (member.of as SchemaNode[]) : member ? [member] : []
    return choices.some((choice) => choice.type === 'object' && choice.attributes?.children)
  }

  /** The `_type` an array member carries, and its policy. */
  function arrayMember(choice: SchemaNode): [string, PolicyNode] | undefined {
    if (choice.type === 'inline' && choice.name) return [choice.name, named(choice.name)]
    if (choice.type !== 'object') return undefined
    const literal = choice.attributes?._type?.value
    if (choice.rest?.type === 'inline' && choice.rest.name) {
      const restEntry = byName.get(choice.rest.name)
      const restType =
        ((restEntry?.value as SchemaNode | undefined)?.attributes?._type?.value?.value as
          | string
          | undefined) ?? choice.rest.name
      return [restType, named(choice.rest.name)]
    }
    if (literal && typeof literal.value === 'string') return [literal.value, compile(choice)]
    return undefined
  }

  function compile(node: SchemaNode, owner?: string): PolicyNode {
    switch (node.type) {
      case 'string':
        return node.value === undefined ? 'text' : 'shared'
      case 'inline':
        return node.name ? named(node.name) : 'shared'
      case 'object':
      case 'document': {
        const attributes = node.attributes ?? {}
        if ('_ref' in attributes) return 'shared'
        const fields: Record<string, PolicyNode> = {}
        for (const [key, attribute] of Object.entries(attributes)) {
          if (key.startsWith('_')) continue
          const role = owner ? roleOf(`${owner}.${key}`) : undefined
          if (role === 'adapt') fields[key] = adapt(compile(attribute.value))
          else if (role) fields[key] = role
          else if (localKeys.has(key)) fields[key] = 'local'
          else if (sharedKeys.has(key) && attribute.value.type === 'string') fields[key] = 'shared'
          else fields[key] = compile(attribute.value)
        }
        if (node.rest) {
          const rest = compile(node.rest)
          const restFields =
            typeof rest === 'string' && rest.startsWith('#') ? types[rest.slice(1)] : rest
          if (restFields && typeof restFields === 'object' && 'o' in restFields) {
            Object.assign(fields, restFields.o)
          }
        }
        if (node.type !== 'document' && Object.values(fields).every(isShared)) return 'shared'
        return {o: fields}
      }
      case 'array': {
        if (isPortableText(node)) return 'text'
        const member = node.of as SchemaNode
        const choices = member.type === 'union' ? (member.of as SchemaNode[]) : [member]
        const members: Record<string, PolicyNode> = {}
        for (const choice of choices) {
          const result = arrayMember(choice)
          if (result) members[result[0]] = result[1]
        }
        if (Object.values(members).every(isShared)) return 'shared'
        return {a: members}
      }
      case 'union': {
        const choices = (node.of as SchemaNode[]).map((choice) => compile(choice))
        return choices.find((choice) => !isShared(choice)) ?? 'shared'
      }
      default:
        return 'shared'
    }
  }

  const documents: Record<string, PolicyNode> = {}
  for (const type of syncedTypes) {
    const entry = byName.get(type)
    if (!entry) {
      throw new Error(
        `markets: ${type} is not in the schema extract. Run \`sanity schema extract\`.`,
      )
    }
    documents[type] = compile(entry, type)
  }

  // Keep only the named types the synced documents reach.
  const reached = new Set<string>()
  function visit(node: PolicyNode) {
    if (typeof node === 'string') {
      if (node.startsWith('#') && !reached.has(node.slice(1))) {
        reached.add(node.slice(1))
        visit(types[node.slice(1)] ?? 'shared')
      }
      return
    }
    if ('adapt' in node) visit(node.adapt)
    else Object.values('o' in node ? node.o : node.a).forEach(visit)
  }
  Object.values(documents).forEach(visit)

  return {
    documents,
    types: Object.fromEntries([...reached].sort().map((name) => [name, types[name]])),
  }
}

/** The policy as a TypeScript module, `export const POLICY: Policy = …`. */
export function policyModule(
  policy: Policy,
  header = 'Generated by sanity-plugin-markets. Do not edit.',
): string {
  return (
    `// ${header}\n` +
    `import type {Policy} from 'sanity-plugin-markets/core'\n\n` +
    `export const POLICY: Policy = ${JSON.stringify(policy, null, 2)}\n`
  )
}
