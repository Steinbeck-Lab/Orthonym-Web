import { ORGANIC_SCOPE_NOTE, limitReasonFor } from '../lib/limitReasons'
import { strippedNote, structureAlt, typedInput } from '../lib/strippedNote'
import { NAMED_STATUSES, STATE_CLASS, VERIFIED_STATUSES, isMismatchHere, isUncheckedHere, stateLabelFor } from '../lib/statuses'
import useDepiction from '../lib/useDepiction'
import CopyButton from './CopyButton'
import ReportLink from './ReportLink'
import ShareButton from './ShareButton'
import ResolvingName from './ResolvingName'
import TierLamp from './TierLamp'
import { ChemFormula } from './Typeset'

/**
 * One cell of the sampler grid.
 *
 * phase: 'pending' (queued, result not yet revealed) | 'active' (currently
 *        resolving into place) | 'done' (settled, final state)
 */
export default function Tile({
  row,
  phase,
  index = 0,
  reduceMotion,
  // For "Report SMILES on GitHub": the page, and the switches the row was
  // named with. /check passes its own; Home's rows carry theirs.
  where = 'Home',
  settings = row.settings,
}) {
  const { smiles, status, name, formula, error, depiction_svg, roundtrip_smiles, roundtrip_match } = row
  // The RETRANSLATED structure: what OPSIN parsed the name back to. The naming
  // result only ships the INPUT's picture, so this one is drawn on demand from
  // roundtrip_smiles. A null roundtrip (no round trip ran) is a no-op fetch.
  const retrans = useDepiction(roundtrip_smiles)
  const reason = limitReasonFor(row)
  const stripped = strippedNote(row)
  const isPending = phase === 'pending'
  const isActive = phase === 'active'
  const animateName = isActive && !reduceMotion

  const stateClass = isPending ? 'pending' : STATE_CLASS[status] || status
  const label = isPending
    ? 'Resolving'
    : status === 'error'
      ? error || 'Could not parse this SMILES string'
      : stateLabelFor(row)

  return (
    <li
      className={`tile tile--${stateClass}${isActive ? ' tile--active' : ''}`}
      aria-busy={isActive || isPending}
      /* --i staggers the card's own arrival. The cards used to appear with no
         transition at all, which read as a jolt next to the name resolving
         inside them. */
      style={{ '--i': index }}
    >
      {/* THE NAME LEADS the card (owner instruction 2026-09-03: title bold,
          larger, at the top), with the copy button inline at the end of it and
          the PIN/round-trip verdict in olive directly beneath -- the proof sits
          with the claim rather than in the foot. */}
      {!isPending && NAMED_STATUSES.has(status) && (
        <div className={`tile__name-block tile__name-block--${STATE_CLASS[status]}`}>
          <span className="tile__name-line">
            <ResolvingName name={name} animate={animateName} />
            <CopyButton text={name} label={`Copy name for result ${index + 1}`} />
            <ShareButton fields={{ smiles }} />
          </span>
        </div>
      )}

      {!isPending && NAMED_STATUSES.has(status) && (
        <div className="tile__verify">
          {/* The lamp lives INSIDE the label, not beside it. `.tile__verify`
              is a flex COLUMN, so a sibling lamp became its own row above
              the words; nested, it flows inline with them and needs no
              layout rule of its own here.
              `fresh` on the tile that is resolving into place is the one
              moment a PIN's lamp breathes -- the same signal ResolvingName
              already animates on, so the two read as one arrival rather
              than two effects. */}
          <span className="tile__verify-label">
            <TierLamp row={row} fresh={isActive} />
            {label}
          </span>
          {roundtrip_smiles ? (
            <span className="tile__verify-rt">
              round-trip check: <code>{roundtrip_smiles}</code>{' '}
              {roundtrip_match ? '— matches ✓' : '— does not match ✗'}
            </span>
          ) : (
            VERIFIED_STATUSES.has(status) && (
              <span className="tile__verify-rt">
                round-trip check: unavailable — could not confirm this result
              </span>
            )
          )}
        </div>
      )}

      <div className="tile__head">
        {/* What the visitor typed: after salt stripping `smiles` is the kept
            fragment, and the note in the foot says what went. */}
        <code className="tile__smiles" title={typedInput(row)}>
          {typedInput(row)}
        </code>
      </div>

      <div className="tile__patch">
        {isPending && (
          <div className="tile__pending-cloth" aria-hidden="true">
            <span className="tile__pending-dash" />
            <span className="tile__pending-dash" />
            <span className="tile__pending-dash" />
          </div>
        )}

        {/* Input structure and the retranslated one, side by side, so the
            round-trip claim is something the eye can check. The second panel
            only appears when a round trip actually ran. */}
        {!isPending && NAMED_STATUSES.has(status) && depiction_svg && (
          <div className="tile__depictions">
            <figure className="tile__depiction">
              <img src={depiction_svg} alt={`2D structure ${structureAlt(row)}`} />
              <figcaption className="tile__depiction-cap">Input</figcaption>
            </figure>
            {roundtrip_smiles && (
              <figure className="tile__depiction">
                {retrans.svg ? (
                  <img src={retrans.svg} alt={`2D structure OPSIN re-parsed from the name, "${roundtrip_smiles}"`} />
                ) : (
                  <span className="tile__depiction-note">
                    {retrans.loading ? 'Drawing…' : 'No picture'}
                  </span>
                )}
                <figcaption className="tile__depiction-cap">
                  Re-parsed {roundtrip_match ? '✓' : '✗'}
                </figcaption>
              </figure>
            )}
          </div>
        )}

        {!isPending && status === 'abstain' && (
          <div className="tile__name-block tile__name-block--abstain" aria-hidden="true">
            <span className="tile__weave" />
          </div>
        )}

        {!isPending && status === 'error' && (
          <div className="tile__name-block tile__name-block--error" aria-hidden="true">
            <span className="tile__snip tile__snip--a" />
            <span className="tile__snip tile__snip--b" />
          </div>
        )}
      </div>

      {/* The foot renders only when it has something to say. A verified PIN or
          fallback moved its label and proof up into the olive verdict, leaving
          the foot empty -- and an empty foot still drew its top hairline and
          padding, which was the whitespace at the card's bottom edge. A
          salt-stripped row always has something to say: what was removed. */}
      {(isPending ||
        !NAMED_STATUSES.has(status) ||
        status === 'best_effort' ||
        stripped ||
        row.organic_scope_note ||
        (status === 'abstain' && formula)) && (
      <div className="tile__foot">
        {/* The state label lives with the name (in the olive verdict) for a
            named result; the foot carries it only for the states that have no
            name to sit under -- pending, abstain, error. */}
        {(isPending || !NAMED_STATUSES.has(status)) && (
          <span className="tile__state-label">
            {/* Pending has no tier yet, so TierLamp returns null for it and
                the label stands alone -- an unlit lamp would claim the engine
                had already decided something. */}
            <TierLamp row={isPending ? undefined : row} />
            {label}
          </span>
        )}
        {/* The link back to the control that produced this tier. Without it
            the tier reads as a property of the MOLECULE rather than a
            consequence of a switch the reader can turn off. The switch's own
            hint states the forward direction; this is the reverse, in the one
            place it matters.

            TWO switches can produce a best-effort row now, and they need
            different sentences -- naming the wrong one sends the reader to a
            control that will not do what the sentence promises. The row itself
            says which: a genuine best-effort name (the general engine built
            all or part of it, on either pass) still HAD its round trip run,
            so it carries a
            roundtrip_smiles. A null one means no round-trip result here, which
            is usually the OPSIN-verify switch being off -- or an input RDKit
            cannot read, or a name OPSIN cannot read back -- which is why the
            sentence says what did not happen and makes the switch advice
            conditional rather than asserting which cause it was.

            Derived from the ROW, deliberately, not from the live switch
            position passed down as a prop: this tile may be from an earlier
            submission, or served from cache, and the switch may have been
            flipped since. The row's own data is the truth about the row.

            Not a "check again" button either: the engine is deterministic, so
            a retry returns the same answer. */}
        {!isPending && status === 'best_effort' && (
          <span className="tile__origin">
            {isUncheckedHere(row)
              ? 'No round-trip result here, so none is shown. If OPSIN verify is off, turn it on to run one.'
              : isMismatchHere(row)
                ? 'OPSIN read this name back as the different structure shown above.'
                : 'Built partly or wholly by the general engine, not the strict PIN rules.'}
          </span>
        )}
        {/* Why the engine declined (lib/limitReasons.js). Abstain only: an
            error row's own message already says what went wrong. */}
        {!isPending && reason && <span className="tile__origin">{reason}</span>}
        {!isPending && stripped && <span className="tile__origin">{stripped}</span>}
        {!isPending && row.organic_scope_note && <span className="tile__origin">{ORGANIC_SCOPE_NOTE}</span>}
        {!isPending && status === 'abstain' && formula && (
          <span className="tile__formula">
            Formula: <ChemFormula formula={formula} />
          </span>
        )}
        {!isPending && <ReportLink row={row} where={where} settings={settings} />}
      </div>
      )}
    </li>
  )
}
