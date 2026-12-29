import {defineArrayMember, defineField, type SchemaTypeDefinition} from 'sanity'

import {isSyncedType, resolveMarkets, type MarketsConfig} from '../core/config'
import {marketMedia} from './MarketMark'

type DocumentDefinition = Extract<SchemaTypeDefinition, {type: 'document'}> & {
  fields: {name: string; group?: string | string[]}[]
  groups?: {name: string}[]
  preview?: {
    select?: Record<string, string>
    prepare?: (value: Record<string, unknown>, viewOptions?: unknown) => Record<string, unknown>
  }
}

/** Selected for list previews: the twin's field states, for the "to review" badge. */
const FIELDS_KEY = '__marketsFields'

/** The `i18n` field the sync writes on twins (`I18nState`). Hidden and read-only. */
function i18nField(type: string, group: string | undefined) {
  return defineField({
    name: 'i18n',
    title: 'Translation state',
    type: 'object',
    ...(group ? {group} : {}),
    hidden: true,
    readOnly: true,
    fields: [
      defineField({name: 'source', type: 'reference', to: [{type}], weak: true}),
      defineField({
        name: 'fields',
        type: 'array',
        of: [
          defineArrayMember({
            name: 'i18nField',
            type: 'object',
            fields: [
              defineField({name: 'path', type: 'string'}),
              defineField({name: 'role', type: 'string', options: {list: ['adapt']}}),
              defineField({name: 'mode', type: 'string', options: {list: ['fallback', 'auto']}}),
              defineField({name: 'sourceHash', type: 'string'}),
              defineField({name: 'valueHash', type: 'string'}),
              defineField({name: 'outdated', type: 'boolean'}),
              defineField({name: 'sourceText', type: 'text'}),
            ],
          }),
        ],
      }),
    ],
  })
}

/**
 * A synced document type, ready for Markets: new documents start in the source language, twins get
 * the `i18n` field the sync writes, and list previews badge a twin with a field to review. The
 * plugin applies it to every synced type; types that aren't synced pass through unchanged.
 */
export function withMarkets(
  config: MarketsConfig,
  definition: SchemaTypeDefinition,
): SchemaTypeDefinition {
  if (definition.type !== 'document' || !isSyncedType(config, definition.name)) return definition
  const {languageField, sourceLanguage} = resolveMarkets(config)
  const type = definition as DocumentDefinition
  const existing = type.fields.find((field) => field.name === languageField)
  const group =
    (Array.isArray(existing?.group) ? existing.group[0] : existing?.group) ?? type.groups?.[0]?.name

  const fields = [
    ...(existing
      ? type.fields.map((field) =>
          field === existing ? {...field, initialValue: sourceLanguage} : field,
        )
      : [
          defineField({
            name: languageField,
            type: 'string',
            readOnly: true,
            hidden: true,
            initialValue: sourceLanguage,
            ...(group ? {group} : {}),
          }),
          ...type.fields,
        ]),
    ...(type.fields.some((field) => field.name === 'i18n') ? [] : [i18nField(type.name, group)]),
  ]

  const preview = type.preview
  const icon = type.icon
  return {
    ...type,
    fields,
    preview: {
      ...preview,
      select: {...(preview?.select ?? {title: 'title'}), [FIELDS_KEY]: 'i18n.fields'},
      prepare: (value: Record<string, unknown>, viewOptions?: unknown) => {
        const {[FIELDS_KEY]: marketFields, ...rest} = value
        const prepared = preview?.prepare ? preview.prepare(rest, viewOptions) : rest
        return {
          ...prepared,
          media: marketMedia(
            prepared.media ?? icon,
            marketFields as {outdated?: boolean}[] | undefined,
          ),
        }
      },
    },
  } as SchemaTypeDefinition
}
