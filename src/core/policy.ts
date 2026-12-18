/**
 * The field policy: how each field of a synced type follows the source language. Generated from
 * the schema (`sanity-plugin-markets/policy`), read by the Function and the Studio.
 *
 * - `text`: translated per language.
 * - `shared`: follows the source; read-only in a twin.
 * - `local`: each language's own (a URL handle); copied once, never synced.
 * - `{o}`: an object whose fields have their own roles. `{a}`: an array whose items, by `_type`,
 *   have their own roles; its order and membership follow the source.
 * - `#name`: a named type, in `Policy.types`.
 */

export type PolicyNode =
  | 'text'
  | 'shared'
  | 'local'
  | `#${string}`
  | {o: Record<string, PolicyNode>}
  | {a: Record<string, PolicyNode>}

export type Policy = {
  /** Document type → its fields. */
  documents: Record<string, PolicyNode>
  /** Named types the documents use. */
  types: Record<string, PolicyNode>
}

/** What an editor may do with a field of a twin: the policy roles, plus `container`. */
export type FieldRoleInTwin = 'text' | 'local' | 'shared' | 'container'

/** A path segment as Sanity's form gives it. */
export type FormPathSegment = string | number | {_key: string} | [number | '', number | '']

/** Follows `#name` references to the named node. Unknown names are `shared`. */
export function resolveNode(policy: Policy, node: PolicyNode | undefined): PolicyNode {
  let current = node
  for (
    let depth = 0;
    typeof current === 'string' && current.startsWith('#') && depth < 32;
    depth++
  ) {
    current = policy.types[current.slice(1)]
  }
  return current ?? 'shared'
}

const isKeySegment = (segment: unknown): segment is {_key: string} =>
  typeof segment === 'object' && segment !== null && !Array.isArray(segment) && '_key' in segment

/** The value at `path` in `document`, following string, index and `_key` segments. */
function valueAt(document: unknown, path: readonly FormPathSegment[]): unknown {
  let value: unknown = document
  for (const segment of path) {
    if (value == null || typeof value !== 'object') return undefined
    if (typeof segment === 'string') value = (value as Record<string, unknown>)[segment]
    else if (typeof segment === 'number') value = Array.isArray(value) ? value[segment] : undefined
    else if (isKeySegment(segment)) {
      value = Array.isArray(value)
        ? value.find((item) => (item as {_key?: string})?._key === segment._key)
        : undefined
    } else return undefined
  }
  return value
}

/**
 * The policy node at `path` of a `type` document, resolved. Array items are found in `document`
 * to read their `_type`. Inside a `text`, `local` or `shared` field, the whole value is that one
 * field, so its role is returned. A path the policy doesn't know is `shared`.
 */
export function nodeAt(
  policy: Policy,
  type: string,
  document: unknown,
  path: readonly FormPathSegment[],
): PolicyNode {
  let node = resolveNode(policy, policy.documents[type])
  for (let index = 0; index < path.length; index++) {
    if (typeof node === 'string') return node
    const segment = path[index]
    if (typeof segment === 'string' && 'o' in node) {
      node = resolveNode(policy, node.o[segment])
    } else if (typeof segment !== 'string' && 'a' in node) {
      const item = valueAt(document, path.slice(0, index + 1)) as {_type?: string} | undefined
      node = resolveNode(policy, node.a[item?._type ?? ''])
    } else {
      return 'shared'
    }
  }
  return node
}

/** The role of the field at `path` of a twin: `text`, `local`, `shared` or `container`. */
export function fieldRole(
  policy: Policy,
  type: string,
  document: unknown,
  path: readonly FormPathSegment[],
): FieldRoleInTwin {
  const node = nodeAt(policy, type, document, path)
  return typeof node === 'string' ? (node as FieldRoleInTwin) : 'container'
}
