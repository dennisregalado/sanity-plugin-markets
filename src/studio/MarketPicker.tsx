import {ChevronDownIcon} from '@sanity/icons/ChevronDown'
import {SearchIcon} from '@sanity/icons/Search'
import {TranslateIcon} from '@sanity/icons/Translate'
import {Box, Button, Card, Flex, Spinner, Stack, Text, TextInput} from '@sanity/ui'
import {Menu, MenuButton, MenuItem} from '@sanity/ui/menu'
import {Tooltip} from '@sanity/ui/tooltip'
import {useState, type CSSProperties, type ReactNode} from 'react'

import type {MarketLanguage} from '../core/config'
import {
  languageCode,
  MARKET_SEARCH_THRESHOLD,
  marketCode,
  marketEmoji,
  marketMatches,
  marketName,
  publishingText,
} from './market'

/** One row of the picker: a language's document and its state, as the row's second line. */
export type MarketOption = {
  language: MarketLanguage
  /** Where it stands against the source: `Source`, `Up to date`, `3 to review`… */
  status: string
  /** Fields of this language's document that need review. */
  outdated: number
  /** Its published version exists. */
  published: boolean
  /** Its draft exists: unpublished, or edited since it was published. */
  draft: boolean
  /** No document in this language yet: the row is shown but can't be picked. */
  disabled: boolean
}

/**
 * The perspective switcher's pill (`ReleasesNavContainer`): a bordered, round card with 2px
 * padding and gap, and a -3px block margin so it keeps the header's button height. The preview
 * bar's market picker in `sanity-plugin-visual-editor` is drawn the same way.
 */
const PILL_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  padding: 2,
  margin: '-3px 0',
}

/** The searchable list's height cap: five rows and half of the sixth, so it reads as scrollable. */
const LIST_MAX_HEIGHT = 255

function Emoji({children}: {children: ReactNode}) {
  return (
    <Text size={1}>
      <span style={{fontSize: '1.15em', lineHeight: 1}}>{children}</span>
    </Text>
  )
}

/**
 * A mark drawn as a Sanity icon is drawn: an SVG one `em` high on the icons' 25-unit grid, marked
 * `data-sanity-icon`, in a `Text`. `Text` sizes and lines up its icons with its letters (the
 * chevron, the translate icon), so the mark sits level with the market's code and the language
 * code, whatever the font. Its viewBox is only as wide as the mark, so the gaps beside it are the
 * flex gaps alone.
 */
function Mark({
  width,
  label,
  children,
}: {
  /** The mark's width in grid units. */
  width: number
  label: string
  children: ReactNode
}) {
  return (
    <Text size={1}>
      <svg
        role="img"
        aria-label={label}
        width={`${width / 25}em`}
        height="1em"
        viewBox={`0 0 ${width} 25`}
        data-sanity-icon="markets-mark"
        // Text's icon margin trims the icons' padding on all sides; these marks have none across
        style={{marginLeft: 0, marginRight: 0}}
      >
        <title>{label}</title>
        {children}
      </svg>
    </Text>
  )
}

/** The dots' and the rhombus' grid units: 6 make 5px at the 21px of a size 1 `Text` icon. */
const DOT = 6
const DOT_GAP = 4

/**
 * Fields to review, on the pill: the caution rhombus that marks them on the form (`MarketMark`),
 * at the publishing dots' scale. A row says it in words instead.
 */
function ReviewMark({count}: {count: number}) {
  const half = 5
  return (
    <Mark width={half * 2} label={`${count} to review`}>
      <path
        d={`M${half} ${12.5 - half}L${half * 2} 12.5L${half} ${12.5 + half}L0 12.5Z`}
        fill="var(--card-badge-caution-icon-color)"
      />
    </Mark>
  )
}

/**
 * The publishing state as the Studio's document lists show it: a green dot for the published
 * version and a yellow one for a draft. Drawn here, as Studio v7 doesn't export its indicator.
 */
function PublishingDots(state: {published: boolean; draft: boolean}) {
  const colors = [
    state.published && 'var(--card-badge-positive-dot-color)',
    state.draft && 'var(--card-badge-caution-dot-color)',
  ].filter((color): color is string => Boolean(color))
  if (colors.length === 0) return null
  return (
    // A default-tone card resets the badge colors, which a selected row's card changes
    <Card as="span" tone="default" style={{background: 'transparent'}}>
      <Mark
        width={colors.length * DOT + (colors.length - 1) * DOT_GAP}
        label={publishingText(state)}
      >
        {colors.map((color, index) => (
          <circle
            key={color}
            cx={DOT / 2 + index * (DOT + DOT_GAP)}
            cy={12.5}
            r={DOT / 2}
            fill={color}
          />
        ))}
      </Mark>
    </Card>
  )
}

/**
 * The document header's market picker, drawn like the perspective switcher: a pill with the
 * document's market (its country's flag and code) that opens the document's other languages, and
 * beside it the language, as plain text. A dot on the pill marks fields to review. Each row says
 * whether that language's document is the source, up to date or to review, and whether it's a
 * draft. Past three markets the menu gets a search field, and its list scrolls.
 */
export function MarketPicker({
  id,
  current,
  options,
  onPick,
}: {
  /** The menu button's ID, unique on the page. */
  id: string
  /** The open document's language. */
  current: MarketLanguage
  /** One per configured language, or `undefined` while the documents load. */
  options: MarketOption[] | undefined
  onPick: (language: MarketLanguage) => void
}) {
  const [filter, setFilter] = useState('')
  const searchable = (options?.length ?? 0) > MARKET_SEARCH_THRESHOLD
  const visible = searchable
    ? options?.filter(({language}) => marketMatches(language, filter))
    : options
  const currentOption = options?.find(({language}) => language.id === current.id)
  const toReview = (currentOption?.outdated ?? 0) > 0

  const row = ({language, status, published, draft, disabled}: MarketOption) => (
    <MenuItem
      key={language.id}
      paddingX={3}
      paddingY={2}
      selected={language.id === current.id}
      disabled={disabled}
      onClick={() => onPick(language)}
    >
      <Flex align="center" gap={3}>
        <Emoji>{marketEmoji(language)}</Emoji>
        <Stack gap={2} flex={1} style={{minWidth: 0}}>
          <Text size={1} weight="medium" textOverflow="ellipsis">
            {marketName(language)}
          </Text>
          <Text size={1} muted textOverflow="ellipsis">
            {status}
          </Text>
        </Stack>
        <Flex align="center" gap={3} flex="none">
          <PublishingDots published={published} draft={draft} />
          <Box style={{minWidth: 24}}>
            <Text size={1} muted align="right">
              {languageCode(language)}
            </Text>
          </Box>
        </Flex>
      </Flex>
    </MenuItem>
  )

  const loading = (
    <Flex justify="center" padding={3}>
      <Spinner muted />
    </Flex>
  )

  return (
    <Flex align="center" gap={2} flex="none">
      <Card
        border
        radius="full"
        tone="inherit"
        flex="none"
        className="markets-market-picker"
        style={PILL_STYLE}
      >
        <Box padding={2} style={{userSelect: 'none'}}>
          <Flex align="center" gap={2}>
            <Emoji>{marketEmoji(current)}</Emoji>
            <Text size={1} weight="medium">
              {marketCode(current)}
            </Text>
            {toReview && <ReviewMark count={currentOption?.outdated ?? 0} />}
          </Flex>
        </Box>
        <MenuButton
          id={id}
          onClose={() => setFilter('')}
          button={
            <Button
              mode="bleed"
              padding={2}
              radius="full"
              iconRight={ChevronDownIcon}
              aria-label={`Market: ${marketName(current)}`}
            />
          }
          menu={
            searchable ? (
              // The perspective switcher's menu: a search field over the list, at a fixed width
              <Menu padding={0} style={{width: 300, maxWidth: 'calc(100vw - 16px)'}}>
                <Box padding={2} style={{borderBottom: '1px solid var(--card-border-color)'}}>
                  <TextInput
                    fontSize={1}
                    radius={2}
                    icon={SearchIcon}
                    placeholder="Find a market"
                    aria-label="Find a market"
                    value={filter}
                    onChange={(event) => setFilter(event.currentTarget.value)}
                    onKeyDown={(event) => event.stopPropagation()}
                  />
                </Box>
                {/* Only the list scrolls, so the search field stays put. The cap is on a block
                    box: on the flex column itself the rows would shrink. */}
                <Box style={{maxHeight: LIST_MAX_HEIGHT, overflowY: 'auto'}}>
                  <Flex direction="column" gap={1} padding={1}>
                    {visible?.map(row)}
                    {visible?.length === 0 && (
                      <Box padding={3}>
                        <Text size={1} muted>
                          No markets match
                        </Text>
                      </Box>
                    )}
                  </Flex>
                </Box>
              </Menu>
            ) : (
              <Menu padding={1} style={{minWidth: 260}}>
                {options ? options.map(row) : loading}
              </Menu>
            )
          }
          popover={{portal: true, placement: 'bottom-end', constrainSize: true}}
        />
      </Card>
      {/* The document's language: plain, muted text, so the picker stays the one control. */}
      <Tooltip
        content={<Text size={1}>Language: {current.title}</Text>}
        placement="bottom"
        portal
        padding={2}
      >
        <Box
          as="output"
          flex="none"
          padding={2}
          aria-label={`Language: ${current.title}`}
          style={{userSelect: 'none'}}
        >
          <Flex align="center" gap={2}>
            <Text size={1} muted>
              <TranslateIcon />
            </Text>
            <Text size={1} muted weight="medium">
              {languageCode(current)}
            </Text>
          </Flex>
        </Box>
      </Tooltip>
    </Flex>
  )
}
