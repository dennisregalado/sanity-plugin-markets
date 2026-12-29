/**
 * The structure lock for twins, at the data level. The Studio hides the add, remove and reorder
 * controls of default array inputs through their schema options, but a custom array input (a
 * sortable tree, a grid) may ignore those options. So every change a twin's array or shared input
 * makes is checked here first: it may touch text, local and adapt fields, and nothing else.
 */

import {
  fieldRole,
  isAdaptNode,
  nodeAt,
  resolveNode,
  type FormPathSegment,
  type Policy,
  type PolicyNode,
} from './policy'
import {stableStringify} from './sync'

/** A form patch as Sanity's inputs emit it (relative to the input that emits it). */
export type GuardPatch = {
  type: string
  path: readonly FormPathSegment[]
  value?: unknown
}

/**
 * Everything in `value` that a twin may not change: its shared values, and the keys, types and
 * order of its array items. Text, local and adapt values are left out.
 */
export function structureOf(policy: Policy, node: PolicyNode, value: unknown): unknown {
  const resolved = resolveNode(policy, node)
  if (resolved === 'text' || resolved === 'local' || isAdaptNode(resolved)) return null
  if (typeof resolved === 'string' || value === null || typeof value !== 'object') return value
  if ('o' in resolved) {
    if (Array.isArray(value)) return value
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = key.startsWith('_')
        ? child
        : structureOf(policy, resolved.o[key] ?? 'shared', child)
    }
    return out
  }
  if (!Array.isArray(value)) return value
  return value.map((item) => {
    if (item === null || typeof item !== 'object') return item
    const {_type, _key} = item as {_type?: string; _key?: string}
    return {
      _key,
      _type,
      value: structureOf(policy, resolved.a[_type ?? ''] ?? 'shared', item),
    }
  })
}

/**
 * Whether a twin may apply `patch`, emitted by the input at `basePath`. `document` is the twin as
 * it is now. A patch inside a text, local or adapt field always may (in an adapt field, adding,
 * removing and reordering items is the market's override); `setIfMissing` may (it only fills
 * in); a `set` may when it changes no shared value and no array structure; anything else that
 * would add, remove, move or change shared content may not.
 */
export function isPatchAllowed(
  policy: Policy,
  type: string,
  document: unknown,
  basePath: readonly FormPathSegment[],
  patch: GuardPatch,
): boolean {
  const path = [...basePath, ...patch.path]
  const role = fieldRole(policy, type, document, path)
  if (role === 'text' || role === 'local' || role === 'adapt') return true
  if (patch.type === 'setIfMissing') return true
  if (patch.type !== 'set') return false

  const current = valueAtPath(document, path)
  if (stableStringify(current) === stableStringify(patch.value)) return true
  if (role !== 'container') return false
  const node = nodeAt(policy, type, document, path)
  return (
    stableStringify(structureOf(policy, node, current)) ===
    stableStringify(structureOf(policy, node, patch.value))
  )
}

/** Whether every patch of one change is allowed. A change is applied whole or not at all. */
export function arePatchesAllowed(
  policy: Policy,
  type: string,
  document: unknown,
  basePath: readonly FormPathSegment[],
  patches: readonly GuardPatch[],
): boolean {
  return patches.every((patch) => isPatchAllowed(policy, type, document, basePath, patch))
}

function valueAtPath(document: unknown, path: readonly FormPathSegment[]): unknown {
  let value: unknown = document
  for (const segment of path) {
    if (value == null || typeof value !== 'object') return undefined
    if (typeof segment === 'string') value = (value as Record<string, unknown>)[segment]
    else if (typeof segment === 'number') value = Array.isArray(value) ? value[segment] : undefined
    else if (!Array.isArray(segment) && Array.isArray(value)) {
      value = value.find((item) => (item as {_key?: string})?._key === segment._key)
    } else return undefined
  }
  return value
}
