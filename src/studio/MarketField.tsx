import {useToast} from '@sanity/ui/toast'
import {useCallback, useMemo} from 'react'
import {
  isFileSchemaType,
  isImageSchemaType,
  PatchEvent,
  useClient,
  useFormValue,
  type FieldProps,
  type InputProps,
  type ItemProps,
  type SchemaType,
} from 'sanity'

import {languageTitle, resolveMarkets, type MarketsConfigWithPolicy} from '../core/config'
import {arePatchesAllowed, type GuardPatch} from '../core/guard'
import {fieldRole} from '../core/policy'
import {
  entryState,
  getAt,
  pathToString,
  plainText,
  type FieldEntry,
  type I18nState,
  type PathSegment,
} from '../core/sync'
import {isTwin} from '../core/twin'
import {API_VERSION} from './api'
import {FieldMark, Marked, RollUpMark, type MarkState} from './MarketMark'
import {applyMachineTranslation, markReviewed, resetToSource, revertToSource} from './twin-patch'

type FormDocument = {
  _id?: string
  _type?: string
  i18n?: I18nState
} & Record<string, unknown>

/** Array item actions that would change the source's structure. */
const STRUCTURE_ACTIONS = ['add', 'addBefore', 'addAfter', 'remove', 'duplicate', 'copy'] as const

/** The same array type, with the source's items and order fixed: no adding, removing or sorting. */
export function lockedArrayType<T extends SchemaType>(schemaType: T): T {
  const options = (schemaType.options ?? {}) as Record<string, unknown>
  return {
    ...schemaType,
    options: {...options, sortable: false, disableActions: [...STRUCTURE_ACTIONS]},
  }
}

/** Images and files: the asset is shared even when fields inside them (alt text) are translated. */
const holdsAsset = (schemaType: SchemaType) =>
  isImageSchemaType(schemaType) || isFileSchemaType(schemaType)

/** The twin's field entries at `path` and below it. */
function entriesUnder(twin: FormDocument, path: string) {
  return (twin.i18n?.fields ?? []).filter(
    (field) =>
      field.path === path || field.path.startsWith(`${path}.`) || field.path.startsWith(`${path}[`),
  )
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const patchesOf = (event: Parameters<InputProps['onChange']>[0]): GuardPatch[] =>
  PatchEvent.from(event).patches

/**
 * The form components for a config: inputs, fields and array items of twins. On documents that
 * aren't twins they render as they would without Markets.
 */
export function createMarketComponents(options: MarketsConfigWithPolicy) {
  const config = resolveMarkets(options)
  const {policy} = options

  function useTwin() {
    const document = useFormValue([]) as FormDocument | undefined
    return isTwin(options, document) ? document : undefined
  }

  const stateOf = (twin: FormDocument, entry: FieldEntry) =>
    entryState(policy, String(twin._type), twin, entry)

  /**
   * The roll-up of some entries: amber if any needs review, green if any is translated or
   * overridden.
   */
  function rollUp(twin: FormDocument, entries: FieldEntry[]) {
    let translated = 0
    let overridden = 0
    let changed = 0
    for (const entry of entries) {
      const state = stateOf(twin, entry)
      if (state === 'changed') changed++
      else if (state === 'translated') translated++
      else if (state === 'overridden') overridden++
    }
    if (changed) return {state: 'changed' as MarkState, label: `${changed} to review`}
    const parts = [
      translated && plural(translated, '1 field translated', `${translated} fields translated`),
      overridden && plural(overridden, '1 field overridden', `${overridden} fields overridden`),
    ].filter(Boolean)
    if (parts.length) {
      return {
        state: (translated ? 'translated' : 'overridden') as MarkState,
        label: parts.join(', '),
      }
    }
    return undefined
  }

  /**
   * Inputs of a twin: text, local (a URL handle) and adapt fields are editable; everything else
   * follows the source and is read-only; arrays keep the source's items and order, except inside
   * an adapt field, where adding, removing and reordering items is the market's override. Array
   * and shared inputs also have their changes checked, so a custom input that ignores the lock (a
   * sortable tree) can still edit item text but can't add, remove or reorder items.
   */
  function MarketInput(props: InputProps) {
    const twin = useTwin()
    const toast = useToast()
    const type = twin?._type
    const role = type && props.path.length ? fieldRole(policy, type, twin, props.path) : undefined
    const guarded =
      role === 'shared' || (role === 'container' && props.schemaType.jsonType === 'array')
    const {onChange, path} = props

    const guardedOnChange = useCallback(
      (event: Parameters<InputProps['onChange']>[0]) => {
        if (!type || arePatchesAllowed(policy, type, twin, path, patchesOf(event))) {
          onChange(event)
          return
        }
        toast.push({
          id: 'markets-structure-locked',
          status: 'info',
          title: `Structure follows ${languageTitle(config, config.sourceLanguage)}`,
          description: `Add, remove or reorder items in the ${languageTitle(config, config.sourceLanguage)} document.`,
        })
      },
      [onChange, path, toast, twin, type],
    )

    if (!type || !role) return props.renderDefault(props)
    const locked = guarded ? {onChange: guardedOnChange} : {}

    if (role === 'shared') {
      // Read-only alone leaves an array's drag handles, item menus and "Add item" working.
      const schemaType =
        props.schemaType.jsonType === 'array' ? lockedArrayType(props.schemaType) : props.schemaType
      return props.renderDefault({...props, ...locked, schemaType, readOnly: true} as InputProps)
    }
    if (role === 'container' && holdsAsset(props.schemaType)) {
      // Read-only here locks the asset (upload, select, crop); fields inside keep their own role.
      return props.renderDefault({...props, readOnly: true})
    }
    if (role === 'container' && props.schemaType.jsonType === 'array') {
      return props.renderDefault({
        ...props,
        ...locked,
        schemaType: lockedArrayType(props.schemaType),
      } as InputProps)
    }
    return props.renderDefault(props)
  }

  /**
   * Items of a twin's arrays. Each item's menu and drag handle read the array's options from
   * `parentSchemaType`, so the lock is applied here as well as on the array input. Items that
   * contain translated fields carry their roll-up mark.
   */
  function MarketItem(props: ItemProps) {
    const twin = useTwin()
    if (!twin?._type) return props.renderDefault(props)

    const parentRole = fieldRole(policy, twin._type, twin, props.path.slice(0, -1))
    const locked =
      'parentSchemaType' in props &&
      props.parentSchemaType &&
      (parentRole === 'container' || parentRole === 'shared')
    const item = props.renderDefault(
      locked
        ? {
            ...props,
            // An item reads its own read-only state, not the array's: without it a shared
            // reference list still offers "Replace".
            readOnly: parentRole === 'shared' || props.readOnly,
            parentSchemaType: lockedArrayType(props.parentSchemaType),
          }
        : props,
    )

    const mark = rollUp(twin, entriesUnder(twin, pathToString(props.path as PathSegment[])))
    // Always wrapped, mark or not: a changing tree would remount the item and drop focus.
    return (
      <Marked align="center" mark={mark && <RollUpMark state={mark.state} label={mark.label} />}>
        {item}
      </Marked>
    )
  }

  /**
   * Fields of a twin. A field that follows the source looks as in any document. A translated one
   * has a green diamond by its label, amber once the source changed; it opens the field's actions.
   * Fields that contain such fields carry the same diamond, rolled up.
   */
  function MarketField(props: FieldProps) {
    const twin = useTwin()
    if (!twin?._id || !twin.i18n?.source?._ref || props.path.length === 0) {
      return props.renderDefault(props)
    }
    const path = pathToString(props.path as PathSegment[])
    const entry = twin.i18n.fields?.find((field) => field.path === path)
    const state = entry && stateOf(twin, entry)
    // An adapt field that follows the source rolls up the text translated inside it.
    const rolled =
      entry && state !== 'follows'
        ? undefined
        : rollUp(
            twin,
            entriesUnder(twin, path).filter((field) => field !== entry),
          )
    const language = twin[config.languageField]

    // Always wrapped, mark or not: typing the first letter of a translation turns the field green,
    // and a changing tree would remount its input and drop focus.
    return (
      <Marked
        align="label"
        mark={
          entry && state && state !== 'follows' ? (
            <EntryMark
              state={state}
              entry={entry}
              twinId={twin._id}
              sourceId={twin.i18n.source._ref}
              language={typeof language === 'string' ? language : undefined}
            />
          ) : (
            rolled && <RollUpMark state={rolled.state} label={rolled.label} />
          )
        }
      >
        {props.renderDefault(props)}
      </Marked>
    )
  }

  function EntryMark({
    state,
    entry,
    twinId,
    sourceId,
    language,
  }: {
    state: MarkState
    entry: FieldEntry
    twinId: string
    sourceId: string
    language: string | undefined
  }) {
    const client = useClient({apiVersion: API_VERSION})
    const toast = useToast()
    const sourceTitle = languageTitle(config, config.sourceLanguage)
    const attempt = (action: () => Promise<void>) => async () => {
      try {
        await action()
      } catch (error) {
        toast.push({
          status: 'error',
          title: 'Could not update the field',
          description: error instanceof Error ? error.message : undefined,
        })
      }
    }
    const loadSource = useCallback(
      async () => plainText(getAt(await client.getDocument(sourceId), entry.path), 200),
      [client, sourceId, entry.path],
    )
    // With machine translation on, a field follows the source as a machine translation of it.
    const machine = config.machineTranslation
    const languages = useMemo(
      () => (language ? {source: config.sourceLanguage, target: language} : undefined),
      [language],
    )
    const title = languageTitle(config, language)
    if (entry.role === 'adapt') {
      return (
        <FieldMark
          state={state}
          sourceTitle={sourceTitle}
          languageTitle={title}
          loadSource={loadSource}
          note={
            state === 'changed'
              ? `${sourceTitle} changed since ${title} overrode it.`
              : `${title}'s own. Changes in ${sourceTitle} don't reach it.`
          }
          resetLabel={`Reset to ${sourceTitle}`}
          onReset={attempt(() => resetToSource(client, twinId, sourceId, entry, options))}
          onKeep={attempt(() => markReviewed(client, twinId, sourceId, entry))}
        />
      )
    }
    return (
      <FieldMark
        state={state}
        sourceTitle={sourceTitle}
        languageTitle={title}
        loadSource={loadSource}
        resetLabel={machine && languages ? 'Use machine translation' : `Use ${sourceTitle}`}
        onReset={attempt(() =>
          machine && languages
            ? applyMachineTranslation(client, twinId, sourceId, entry, languages, {
                machineTranslation: machine,
              })
            : revertToSource(client, twinId, sourceId, entry),
        )}
        onKeep={attempt(() => markReviewed(client, twinId, sourceId, entry))}
      />
    )
  }

  return {MarketInput, MarketField, MarketItem}
}
