import {RhombusFilledIcon} from '@sanity/icons/RhombusFilled'
import {createImageUrlBuilder as imageUrlBuilder} from '@sanity/image-url'
import {Box, Button, Flex, Stack, Text, useClickOutsideEvent} from '@sanity/ui'
import {Popover} from '@sanity/ui/popover'
import {Tooltip} from '@sanity/ui/tooltip'
/**
 * The marks Markets puts on a twin's form, after Shopify's market overrides: nothing on a field that
 * follows the source language, a diamond beside the label of one that doesn't. Green when it is
 * translated (or, for an adapt field, overridden), amber when the source changed since. The same diamond rolls up to the fields and
 * array items that contain them. A field's own diamond opens its actions.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  isValidElement,
  type ComponentType,
  type ReactNode,
} from 'react'
import {useClient} from 'sanity'

import {API_VERSION} from './api'

/**
 * `machine`: a machine translation that still follows the source; an outline, in grey.
 * `overridden`: an adapt field the market made its own; green, as a translation.
 */
export type MarkState = 'machine' | 'translated' | 'overridden' | 'changed'

const COLOR: Record<MarkState, string> = {
  machine: 'var(--card-muted-fg-color)',
  translated: 'var(--card-badge-positive-icon-color)',
  overridden: 'var(--card-badge-positive-icon-color)',
  changed: 'var(--card-badge-caution-icon-color)',
}

/** Space left of a field for its mark: the form's gutter, as Sanity's own variant marks use. */
const GUTTER = 22

/** Sized like the document header's Published and Draft dots: a 9px box, about as heavy as their 4px circle. */
const MARK_SIZE = 9
/** Padding around the mark: keeps its hit area 21px, as it was with a 17px icon. */
const MARK_PAD = 6

function Diamond({state, label}: {state: MarkState; label?: string}) {
  const outline = state === 'machine'
  // Half the diagonal, measured to the stroke's outer edge for the outline.
  const r = outline ? 2.4 : 2.9
  const c = MARK_SIZE / 2
  return (
    <svg
      aria-hidden={!label}
      width={MARK_SIZE}
      height={MARK_SIZE}
      viewBox={`0 0 ${MARK_SIZE} ${MARK_SIZE}`}
      style={{display: 'block', color: COLOR[state]}}
    >
      {label ? <title>{label}</title> : null}
      <polygon
        points={`${c},${c - r} ${c + r},${c} ${c},${c + r} ${c - r},${c}`}
        fill={outline ? 'none' : 'currentColor'}
        stroke="currentColor"
        strokeWidth={outline ? 1.2 : 0.6}
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Puts `mark` in the gutter left of `children`, level with its label (a field) or its middle
 * (an array item row). An item's mark sits in its field's gutter, under the field's own mark:
 * the space left of an item is the array input's, and some inputs (a sortable tree) put their
 * drag handles there.
 */
export function Marked({
  mark,
  align,
  children,
}: {
  /** Nothing to show: the wrapper stays, so the field keeps its place in the tree. */
  mark: ReactNode
  align: 'label' | 'center'
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{top: number; left: number}>()

  const marked = Boolean(mark)

  useLayoutEffect(() => {
    const root = ref.current
    if (!root || !marked) return undefined
    const measure = () => {
      const box = root.getBoundingClientRect()
      const label = align === 'label' ? root.querySelector('label, legend') : null
      const target = label?.getBoundingClientRect()
      const top = target ? target.top - box.top + target.height / 2 : box.height / 2
      const field =
        align === 'center' ? root.parentElement?.closest('[data-market-mark="label"]') : null
      const left = (field ? field.getBoundingClientRect().left - box.left : 0) - GUTTER
      setPlace((current) => (current?.top === top && current.left === left ? current : {top, left}))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [align, marked])

  return (
    <div ref={ref} data-market-mark={align} style={{position: 'relative'}}>
      {children}
      {marked && place && (
        <div
          style={{
            position: 'absolute',
            left: place.left,
            top: place.top,
            transform: 'translateY(-50%)',
            zIndex: 1,
          }}
        >
          {mark}
        </div>
      )}
    </div>
  )
}

/** A diamond that only explains itself, for fields and items that contain marked fields. */
export function RollUpMark({state, label}: {state: MarkState; label: string}) {
  return (
    <Tooltip content={<Text size={1}>{label}</Text>} placement="left" portal padding={2}>
      <span style={{display: 'block', padding: MARK_PAD}} title={label}>
        <Diamond state={state} label={label} />
      </span>
    </Tooltip>
  )
}

/**
 * A field's own diamond: hovering names its state, clicking shows the source text and the field's
 * actions.
 */
export function FieldMark({
  state,
  sourceTitle,
  languageTitle,
  loadSource,
  note,
  resetLabel,
  onReset,
  onKeep,
}: {
  state: MarkState
  sourceTitle: string
  languageTitle: string
  /** The source language's current text for this field. */
  loadSource: () => Promise<string | undefined>
  /** Shown instead of the source text, which isn't loaded: for adapt fields, which aren't text. */
  note?: string
  /** What resetting the field to follow the source does, e.g. "Use English". */
  resetLabel: string
  onReset: () => Promise<void>
  onKeep: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [source, setSource] = useState<string | null>()
  const [button, setButton] = useState<HTMLElement | null>(null)
  const [popover, setPopover] = useState<HTMLElement | null>(null)

  useClickOutsideEvent(open && (() => setOpen(false)), () => [button, popover])

  useEffect(() => {
    if (!open || note !== undefined) return undefined
    let cancelled = false
    loadSource().then(
      (text) => !cancelled && setSource(text ?? ''),
      () => !cancelled && setSource(null),
    )
    return () => {
      cancelled = true
    }
  }, [open, loadSource, note])

  const run = useCallback(
    (action: () => Promise<void>) => async () => {
      setBusy(true)
      try {
        await action()
        setOpen(false)
      } finally {
        setBusy(false)
      }
    },
    [],
  )

  const title =
    state === 'changed'
      ? `${sourceTitle} changed`
      : state === 'machine'
        ? 'Machine translated'
        : state === 'overridden'
          ? `Overridden for ${languageTitle}`
          : 'Translated'

  return (
    <Popover
      open={open}
      portal
      // Above the label where there is room, so the field's own value stays visible to compare.
      placement="top-start"
      fallbackPlacements={['bottom-start']}
      ref={setPopover}
      content={
        <Stack gap={3} padding={3} style={{maxWidth: 300}}>
          <Text size={1} weight="semibold">
            {title}
          </Text>
          {note !== undefined ? (
            <Text size={1} muted>
              {note}
            </Text>
          ) : (
            <Stack gap={2}>
              <Text size={1} muted>
                {state === 'changed' ? `New ${sourceTitle}` : sourceTitle}
              </Text>
              <Text size={1} muted={!source}>
                {source === undefined
                  ? '…'
                  : source === null
                    ? `Couldn't load the ${sourceTitle} text.`
                    : source
                      ? `“${source}”`
                      : '(empty)'}
              </Text>
            </Stack>
          )}
          {state === 'machine' ? (
            <Text size={1} muted>
              Updates when {sourceTitle} changes. Edit it to make it yours.
            </Text>
          ) : null}
          {state !== 'machine' && (
            <Flex gap={2} justify="flex-end">
              <Button
                mode="ghost"
                fontSize={1}
                padding={2}
                text={resetLabel}
                disabled={busy}
                onClick={run(onReset)}
              />
              {state === 'changed' && (
                <Button
                  tone="caution"
                  fontSize={1}
                  padding={2}
                  text={`Keep ${languageTitle}`}
                  disabled={busy}
                  onClick={run(onKeep)}
                />
              )}
            </Flex>
          )}
        </Stack>
      }
    >
      <Box>
        <Tooltip
          content={<Text size={1}>{title}</Text>}
          placement="left"
          portal
          padding={2}
          disabled={open}
        >
          <button
            ref={setButton}
            type="button"
            aria-label={title}
            onClick={() => setOpen((value) => !value)}
            style={{
              display: 'block',
              padding: MARK_PAD,
              border: 0,
              background: 'none',
              cursor: 'pointer',
              borderRadius: 3,
            }}
          >
            <Diamond state={state} />
          </button>
        </Tooltip>
      </Box>
    </Popover>
  )
}

type MediaDimensions = {width?: number; height?: number; fit?: string; dpr?: number}
type ImageValue = {asset?: {_ref?: string}}

const isImage = (media: unknown): media is ImageValue =>
  !!media && typeof media === 'object' && !isValidElement(media) && 'asset' in media

/** An image value as list media, the size Sanity asks for (what its own previews do). */
function ImageMedia({image, dimensions}: {image: ImageValue; dimensions?: MediaDimensions}) {
  const client = useClient({apiVersion: API_VERSION})
  const width = dimensions?.width ?? 66
  const height = dimensions?.height ?? width
  const src = imageUrlBuilder(client)
    .image(image)
    .width(width)
    .height(height)
    .dpr(dimensions?.dpr ?? 2)
    .fit('crop')
    .url()
  return (
    <img
      src={src}
      alt=""
      style={{width: '100%', height: '100%', objectFit: 'cover', display: 'block'}}
    />
  )
}

/**
 * A document's list media with the amber diamond in its corner when one of its fields needs review.
 * `media` is what the type's preview returns: an icon component, an element or an image value.
 */
export function marketMedia(media: unknown, fields: {outdated?: boolean}[] | undefined): unknown {
  if (!fields?.some((field) => field.outdated)) return media
  return function MarkedMedia({dimensions}: {dimensions?: MediaDimensions}) {
    const Media = media as ComponentType
    const inner = isImage(media) ? (
      <ImageMedia image={media} dimensions={dimensions} />
    ) : isValidElement(media) ? (
      media
    ) : typeof media === 'function' ? (
      <Media />
    ) : null
    return (
      <span style={{position: 'relative', display: 'block', width: '100%', height: '100%'}}>
        {inner}
        <span style={{position: 'absolute', right: -6, top: -6, display: 'block'}}>
          <RhombusFilledIcon
            aria-label="To review"
            style={{
              color: COLOR.changed,
              fontSize: 15,
              display: 'block',
              filter: 'drop-shadow(0 0 1px var(--card-bg-color))',
            }}
          />
        </span>
      </span>
    )
  }
}
