import { NAMED_STATUSES, STATE_CLASS, stateLabelFor } from '../lib/statuses'
import useDepiction from '../lib/useDepiction'
import CopyButton from './CopyButton'
import ShareButton from './ShareButton'
import { ORGANIC_SCOPE_NOTE, limitReasonFor } from '../lib/limitReasons'
import { strippedNote, structureAlt, typedInput } from '../lib/strippedNote'
import ReportLink from './ReportLink'
import ChemName from './Typeset'
import TierLamp from './TierLamp'

/**
 * The 3-or-more-molecules view: a table with the input and retranslated
 * structures drawn inline. Columns, left to right: number, SMILES, input
 * structure, IUPAC name, retranslated structure. The confidence verdict sits on
 * its own row directly beneath the name and the retranslated structure, tinted
 * by tier (owner instruction 2026-09-03). Cards (SamplerGrid) are the 1-2 view;
 * a 10,000-row job is BatchResults, which draws nothing inline by design.
 */
export default function ResultsTable({ rows }) {
  return (
    /* Focusable and named: it scrolls sideways on a narrow screen, and a
       keyboard can only scroll what it can reach. */
    <div className="results-table-wrap" tabIndex={0} role="region" aria-label="Results table">
      <table className="results-table">
        <caption className="sr-only">
          {rows.length} results, one per SMILES, in the order given. Each name has its confidence
          on the line below it.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="results-th--num">#</th>
            <th scope="col">SMILES</th>
            <th scope="col">Input</th>
            <th scope="col">IUPAC name</th>
            <th scope="col">Re-parsed</th>
          </tr>
        </thead>
        {rows.map((row, index) => (
          <ResultRow key={`${row.smiles}-${index}`} row={row} index={index} />
        ))}
      </table>
    </div>
  )
}

function ResultRow({ row, index }) {
  const { smiles, status, name, error, depiction_svg, roundtrip_smiles, roundtrip_match } = row
  const retrans = useDepiction(roundtrip_smiles)
  const reason = limitReasonFor(row)
  const stripped = strippedNote(row)
  const named = NAMED_STATUSES.has(status)
  // Not revealed yet (Home's per-row chase): no status, and certainly not an
  // error -- the row has not failed, it has not been shown.
  const pending = row.phase === 'pending'
  const stateClass = pending ? 'pending' : STATE_CLASS[status] || status
  const label = pending ? 'Resolving' : stateLabelFor(row) || 'Error'

  return (
    <tbody className={`results-group results-group--${stateClass}`} aria-busy={pending || undefined}>
      <tr className="results-row">
        <td className="results-cell--num">{index + 1}</td>
        <td className="results-cell--smiles">
          <code title={typedInput(row)}>{typedInput(row)}</code>
        </td>
        <td className="results-cell--pic">
          {depiction_svg ? (
            <img src={depiction_svg} alt={`Structure ${structureAlt(row)}`} />
          ) : (
            <span className="results-cell__none">—</span>
          )}
        </td>
        <td className="results-cell--name">
          {named ? (
            <span className="results-name">
              <span className="results-name__text">
                <ChemName name={name} />
              </span>
              <CopyButton text={name} label={`Copy name for row ${index + 1}`} />
              <ShareButton fields={{ smiles }} />
            </span>
          ) : (
            <span className="results-cell__none">
              {pending
                ? '—'
                : status === 'error'
                  ? error || 'Could not parse this SMILES string'
                  : stateLabelFor(row)}
            </span>
          )}
          {reason && <span className="limit-reason">{reason}</span>}
          {stripped && <span className="limit-reason">{stripped}</span>}
          {!pending && row.organic_scope_note && <span className="limit-reason">{ORGANIC_SCOPE_NOTE}</span>}
          <ReportLink row={row} where="Home" settings={row.settings} />
        </td>
        <td className="results-cell--pic">
          {roundtrip_smiles ? (
            retrans.svg ? (
              <img src={retrans.svg} alt={`Structure OPSIN re-parsed, "${roundtrip_smiles}"`} />
            ) : (
              <span className="results-cell__none">{retrans.loading ? 'Drawing…' : '—'}</span>
            )
          ) : (
            <span className="results-cell__none">—</span>
          )}
        </td>
      </tr>
      {/* The confidence verdict, tinted by tier, directly beneath the name and
          the retranslated structure -- the two columns it speaks about. */}
      <tr className="results-conf-row">
        <td className="results-conf-row__spacer" aria-hidden="true" />
        <td className="results-conf-row__spacer" aria-hidden="true" />
        <td className="results-conf-row__spacer" aria-hidden="true" />
        <td className="results-conf-cell" colSpan={2}>
          <span className="results-conf">
            <TierLamp row={row} />
            <span className="results-conf__tier">{label}</span>
            {named && roundtrip_smiles && (
              <span className="results-conf__rt">
                {roundtrip_match ? 'round-trip ✓' : 'round-trip ✗'}
              </span>
            )}
          </span>
        </td>
      </tr>
    </tbody>
  )
}
