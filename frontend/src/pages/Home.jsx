import { useEffect, useMemo, useRef, useState } from 'react'
import ExampleChips from '../components/ExampleChips'
import EngineStamp from '../components/EngineStamp'
import SamplerGrid from '../components/SamplerGrid'
import ResultsTable from '../components/ResultsTable'
import ProcessingBar from '../components/ProcessingBar'
import ConfidenceLegend from '../components/ConfidenceLegend'
import Dropzone from '../components/Dropzone'
import BatchResults from '../components/BatchResults'
import Switch from '../components/Switch'
import Icon from '../components/Icon'
import {
  createJob,
  fetchExamples,
  parsePreview,
  translateBatch,
  TranslateJobQueuedError,
} from '../lib/api'
import { jobEntryFromEnvelope, latestOnly, needsJob } from '../lib/batchJob'
import { forgetJob, readJobs, rememberJob } from '../lib/jobStore'
import { MAX_ROWS, parseSmilesLines } from '../lib/parseSmiles'
import { NAMED_STATUSES } from '../lib/statuses'
import useShareLink from '../lib/useShareLink'
import useKetcher from '../lib/useKetcher'
import useReducedMotion from '../lib/useReducedMotion'
import TransportNotice from '../components/TransportNotice'
import './Home.css'

function emptyRow(smiles) {
  return {
    smiles,
    phase: 'pending',
    status: null,
    name: null,
    tier: null,
    formula: null,
    limit_code: null,
    error: null,
    depiction_svg: null,
    roundtrip_smiles: null,
    roundtrip_match: null,
  }
}

// WebGPU flare states: 'off' (unsupported, refused, or reduced motion -- no
// canvas in the DOM at all), 'pending' (canvas mounted, GPU still starting),
// 'live' (drawing). 'off' is also where a failure lands, so a broken driver
// degrades to the plain wordmark instead of an empty box.
function useWordmarkFlare(reduceMotion) {
  const canvasRef = useRef(null)
  const wordmarkRef = useRef(null)
  // Three pieces of state, deliberately not one: `mounted` decides whether the
  // canvas exists, and it is the ONLY thing the renderer effect may depend on.
  // `live` and `failed` are results, and they must never re-run that effect --
  // an earlier version kept a single 'off' | 'pending' | 'live' state and put
  // it in the dependency array, so setting 'live' re-ran the effect, whose
  // cleanup disposed the renderer it had just finished starting. It drew
  // exactly one frame and then sat there, empty, with no error anywhere.
  const [mounted, setMounted] = useState(false)
  const [live, setLive] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // Reduced motion is a refusal, not a downgrade: this thing is a moving
    // light and there is no still version of it worth drawing.
    setMounted(!reduceMotion && typeof navigator !== 'undefined' && 'gpu' in navigator)
  }, [reduceMotion])

  useEffect(() => {
    if (!mounted) return
    const canvas = canvasRef.current
    const wordmark = wordmarkRef.current
    if (!canvas || !wordmark) return

    let cancelled = false
    let renderer
    // One way off for every failure: the import, start-up, or later.
    const turnOff = () => {
      if (!cancelled) setFailed(true)
    }
    // Imported here, not at module scope: vgpu is the single heaviest thing
    // this app can load (a 180 kB chunk), and a visitor without WebGPU must
    // never pay for it.
    import('../lib/flare/renderer')
      .then(({ createRenderer }) => {
        if (cancelled) return undefined
        renderer = createRenderer({ canvas, wordmark, onFail: turnOff })
        return renderer.ready
      })
      .then(() => {
        if (!cancelled) setLive(true)
      })
      .catch((error) => {
        // An adapter that refuses, a driver that dies, a shader that will not
        // compile: all of it ends here, and the page keeps working.
        if (import.meta.env.DEV) console.warn('flare unavailable:', error)
        turnOff()
      })

    return () => {
      cancelled = true
      renderer?.dispose()
    }
  }, [mounted])

  const flare = failed || !mounted ? 'off' : live ? 'live' : 'pending'
  return { flare, flareCanvasRef: canvasRef, wordmarkRef }
}

function Home() {
  const [smilesText, setSmilesText] = useState('')
  const [examples, setExamples] = useState([])
  const [examplesError, setExamplesError] = useState(null)
  const [rows, setRows] = useState([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Best-effort mode. Defaults ON, which is the behaviour Orthonym has always
  // shipped: a molecule the strict namer abstains on gets retried against
  // the escalated one. Turning it off skips that second pass, so a molecule
  // the strict namer declines comes back as an honest abstain.
  const [bestEffort, setBestEffort] = useState(true)
  // OPSIN round-trip verification. Default ON, and it is the thing that earns
  // a result its "pin" or "fallback" badge. Turning it off cannot make a name
  // look better than it is -- the backend's existing downgrade demotes every
  // verified STATUS to best-effort when there is no round trip to show (the
  // engine's own tier is kept), so the switch trades proof for speed and says
  // so on every tile.
  const [verify, setVerify] = useState(true)
  // Opt-in: name only the largest organic fragment. Off by default; every
  // stripped row says what was removed (lib/strippedNote.js).
  const [stripSalts, setStripSalts] = useState(false)
  // The note under the button, in an always-mounted live region. `n` keys
  // the message's node, so the same sentence twice (a second empty submit)
  // is a new node and is read again.
  const [note, setNote] = useState({ text: null, n: 0 })
  const validationNote = note.text
  const setValidationNote = (text) => setNote((prev) => ({ text, n: prev.n + 1 }))
  // Which field a failed submit was about: 'paste' | 'file' | null. Drives
  // aria-invalid, and the note is that field's description.
  const [invalidField, setInvalidField] = useState(null)
  const smilesInputRef = useRef(null)
  // A one-line, screen-reader-only account of an inline run: "Naming 3
  // molecules", then what came back. The results themselves are not a live
  // region -- a name resolving letter by letter would be read out as it goes.
  const [announcement, setAnnouncement] = useState('')
  // What the processing bar says is in flight: the count (null when not
  // known) and whether OPSIN verify was on for it.
  const [inFlight, setInFlight] = useState({ count: null, verify: true })
  const [fetchError, setFetchError] = useState(null)
  const reduceMotion = useReducedMotion()
  const { flare, flareCanvasRef, wordmarkRef } = useWordmarkFlare(reduceMotion)

  // index.html sets `first-load` on a fresh arrival; take it off when the
  // last step of the assembly (the key's lamp) has played, so coming back to
  // Home later does not replay it. CSS owns the timing; this only listens.
  useEffect(() => {
    const root = document.documentElement
    if (!root.classList.contains('first-load')) return undefined
    const done = (event) => {
      if (event.target.classList?.contains('info__bulb-dot')) root.classList.remove('first-load')
    }
    root.addEventListener('animationend', done)
    return () => root.removeEventListener('animationend', done)
  }, [])

  // --- batch input ----------------------------------------------------
  // Two ways in, one card: paste for a handful, a file for the rest. The
  // paste box no longer refuses the eleventh line -- above the server's
  // fast-path limit it submits a background JOB instead, which is what the
  // server would have done anyway (POST /api/translate answers with an
  // envelope, not results, past that point).
  const [inputMode, setInputMode] = useState('paste')

  // The drawing editor, on the Draw tab only. `enabled` gates its 20 s
  // readiness clock: armed on page mount instead, anyone who picks Draw more
  // than 20 s after arriving finds an editor already declared broken, with no
  // iframe having ever existed to break. Same handshake /explain uses.
  const { iframeRef, editorState, handleFrameLoad, handleFrameError, getKetcher } = useKetcher({
    enabled: inputMode === 'draw',
  })
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [job, setJob] = useState(null)
  // The job whose panel has gone terminal (BatchResults' onFinished). A new
  // inline translate replaces a finished panel; a running one stays, with the
  // inline results under the input beside it.
  const [finishedJobId, setFinishedJobId] = useState(null)
  // Picking file A then B quickly must never leave A's preview (and A's
  // molecule count, which the submit sends) beside B. Check guards the same.
  const trackPreview = useRef(latestOnly())

  // A job still RUNNING in this browser is picked back up on load: its owner
  // token is in localStorage precisely so a reload does not lose the ability
  // to stop a 10,000-molecule job. A finished one is not -- BatchResults
  // forgets a job the moment it goes terminal, so reloading clears the page
  // instead of restoring a batch nothing could dismiss.
  useEffect(() => {
    const [mostRecent] = readJobs()
    if (mostRecent) setJob(mostRecent)
  }, [])

  // A share link is named on arrival. More SMILES than the fast path takes
  // are left in the box, not sent as a job nobody asked for.
  useShareLink(({ smiles }) => {
    if (!smiles) return
    setSmilesText(smiles)
    const { lines, total } = parseSmilesLines(smiles)
    if (lines.length && !needsJob(total, MAX_ROWS)) runTranslate(lines)
  })

  const timersRef = useRef([])

  useEffect(() => {
    let cancelled = false
    fetchExamples()
      .then((data) => {
        if (!cancelled) setExamples(data)
      })
      .catch((err) => {
        if (!cancelled) setExamplesError(err?.message || 'network error')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => clearTimers()
  }, [])

  function clearTimers() {
    timersRef.current.forEach((id) => clearTimeout(id))
    timersRef.current = []
  }

  // Reveals settle per SMILES row (the batch "chase"), and within a row
  // ResolvingName animates per character. The direction's STORY promises
  // "rule-by-rule" reveal, but the /api/translate contract (see lib/api.js)
  // returns only a finished name per row, not its rule-firing/fragment
  // boundaries — the Orthonym engine's name_tiered() doesn't expose that
  // granularity today. Per-character is the honest stand-in for "assembled
  // piece by piece" until a fragment-level API exists to reveal true rule
  // order.
  function runTranslate(lines) {
    clearTimers()
    setFetchError(null)
    // The render shows a job panel before anything else, so a FINISHED job
    // left on screen used to hide this result entirely.
    if (job && job.jobId === finishedJobId) setJob(null)
    setRows(lines.map(emptyRow))
    setIsSubmitting(true)
    setInvalidField(null)
    setInFlight({ count: lines.length, verify })
    setAnnouncement(`Naming ${lines.length === 1 ? '1 molecule' : `${lines.length} molecules`}…`)

    translateBatch(lines, { bestEffort, verify, stripSalts })
      .then((named) => {
        setIsSubmitting(false)
        // The switches THIS submission used, on the row itself: they may be
        // flipped before the reader acts on a tile, and "Report SMILES on
        // GitHub" must state what produced the result, not what is set now.
        const results = named.map((result) => ({ ...result, settings: { bestEffort, verify, stripSalts } }))
        const namedCount = results.filter((result) => NAMED_STATUSES.has(result.status)).length
        setAnnouncement(
          namedCount === results.length
            ? `${results.length === 1 ? '1 molecule' : `${results.length} molecules`} named.`
            : `${namedCount} of ${results.length} molecules named; ${results.length - namedCount} not named.`
        )

        if (reduceMotion) {
          setRows(results.map((result) => ({ ...result, phase: 'done' })))
          return
        }

        let i = 0
        const revealNext = () => {
          if (i >= results.length) return
          const current = i
          setRows((prev) =>
            prev.map((row, idx) =>
              idx === current ? { ...results[current], phase: 'active' } : row,
            ),
          )
          const nameLength = results[current]?.name?.length ?? 0
          const chaseDuration = Math.min(1100, 380 + nameLength * 32)

          const settleTimer = setTimeout(() => {
            setRows((prev) =>
              prev.map((row, idx) => (idx === current ? { ...row, phase: 'done' } : row)),
            )
          }, chaseDuration)
          timersRef.current.push(settleTimer)

          i += 1
          const nextTimer = setTimeout(revealNext, chaseDuration + 90)
          timersRef.current.push(nextTimer)
        }
        revealNext()
      })
      .catch((err) => {
        setIsSubmitting(false)
        setAnnouncement('')
        if (err instanceof TranslateJobQueuedError) {
          // Not a failure: the work is running on the server, it just did not
          // finish inside the fast-path timeout. This used to say "this page
          // cannot track a queued job's progress -- try a smaller batch",
          // which was true when there was no batch UI and became FALSE the
          // moment there was one. It hands the job to the batch panel now,
          // which is what the panel is for.
          const entry = {
            jobId: err.jobId,
            ownerToken: err.ownerToken,
            moleculeCount: err.moleculeCount,
            // Not from the error -- TranslateJobQueuedError carries no status
            // -- but a fact: the fast path timed out because the job is still
            // going. The store only needs to know it is not terminal.
            status: 'running',
          }
          rememberJob(entry)
          setJob(entry)
          setFinishedJobId(null)
          setRows([])
          setValidationNote(
            `That took longer than the fast path allows, so it is running as a job you can ` +
              `watch, stop and download below.`
          )
          return
        }
        setFetchError(err ?? new Error('unknown network error'))
        setRows([])
      })
  }

  async function submitJob({ text = '', chosenFile = null, count = null }) {
    setIsSubmitting(true)
    setInFlight({ count, verify })
    setInvalidField(null)
    setValidationNote(null)
    setFetchError(null)
    try {
      const envelope = await createJob({ file: chosenFile, text, bestEffort, verify, stripSalts })
      // Remember it BEFORE anything else can fail: owner_token is returned
      // exactly once, and losing it means the job can never be stopped.
      const entry = jobEntryFromEnvelope(envelope, count)
      rememberJob(entry)
      setJob(entry)
      setFinishedJobId(null)
      setRows([])
    } catch (err) {
      // The server's own sentence is the useful one here: over the size cap,
      // no smiles column in the CSV, too many concurrent jobs.
      setValidationNote(err?.message || 'Could not start the job.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function submitDrawing() {
    const ketcher = getKetcher()
    if (!ketcher) {
      setValidationNote('The drawing area is still starting up. Give it a moment and try again.')
      return
    }
    let structure = ''
    try {
      structure = (await ketcher.getSmiles()) || ''
    } catch {
      setValidationNote('Could not read your drawing. Try drawing it again.')
      return
    }
    structure = structure.trim()
    if (!structure) {
      setValidationNote('Draw a molecule first, then press Translate.')
      return
    }
    // One molecule, so it takes the inline path and lands in the tiles beside
    // the editor -- no job, no progress bar.
    setValidationNote(null)
    setSmilesText(structure)
    runTranslate([structure])
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (isSubmitting) return

    if (inputMode === 'draw') {
      void submitDrawing()
      return
    }

    if (inputMode === 'file') {
      if (!file) {
        setValidationNote('Choose a .sdf, .mol, .csv or .smi file first.')
        // The form is noValidate: the field says it is the problem, and
        // focus goes to it.
        setInvalidField('file')
        document.getElementById('batch-file')?.focus()
        return
      }
      void submitJob({ chosenFile: file, count: preview?.molecule_count ?? null })
      return
    }

    const { lines, total } = parseSmilesLines(smilesText)
    if (!lines.length) {
      setValidationNote('Enter at least one SMILES string (one per line) before translating.')
      setInvalidField('paste')
      smilesInputRef.current?.focus()
      return
    }

    if (needsJob(total, MAX_ROWS)) {
      // Recomputed from the freshly parsed `total` rather than reading
      // `overFastPath`: the render-time count and the submit-time text are
      // the same in practice, and this keeps the decision next to the data
      // it was taken from.
      // The whole text goes up, not the truncated `lines`: the point of the
      // job path is that nothing gets dropped.
      void submitJob({ text: smilesText, count: total })
      return
    }

    setValidationNote(null)
    runTranslate(lines)
  }

  async function acceptFile(chosen) {
    setFile(chosen)
    setPreview(null)
    setValidationNote(null)
    setInvalidField(null)
    if (!chosen) {
      // Retires a preview still in flight for the file just removed.
      trackPreview.current(Promise.resolve(null))
      return
    }
    try {
      const { stale, value } = await trackPreview.current(parsePreview({ file: chosen, bestEffort, verify }))
      if (!stale) setPreview(value)
    } catch (err) {
      // A preview that fails is not a submission that fails; say so and let
      // them try anyway.
      setValidationNote(`Could not read that file: ${err?.message ?? 'unknown error'}`)
    }
  }

  /** Remove, on the drop zone's manifest. acceptFile(null) already IS this
   *  reset, so Remove is that call under a name rather than a second copy. */
  function clearFile() {
    void acceptFile(null)
  }

  function startAnother() {
    if (job) forgetJob(job.jobId)
    setJob(null)
    setFinishedJobId(null)
    setFile(null)
    setPreview(null)
    setValidationNote(null)
  }

  // aria-disabled rather than disabled on the tabs while a submission runs:
  // Enter on a focused tab submits the form, and a disabled radio would then
  // drop the focus it holds. The refusal lives here instead.
  function chooseMode(mode) {
    if (isSubmitting) return
    setInputMode(mode)
    setInvalidField(null)
  }

  async function handleExamplePick(example) {
    if (isSubmitting) return

    // On the Draw tab an example DRAWS itself rather than naming itself.
    // Translating it there would answer a question the tab is not asking and
    // leave the canvas empty; loading it in means you can look at the
    // structure, edit it, and then press Translate -- which is the whole
    // point of picking an example while drawing.
    if (inputMode === 'draw') {
      const ketcher = getKetcher()
      if (!ketcher) {
        setValidationNote('The drawing area is still starting up. Give it a moment and try again.')
        return
      }
      try {
        await ketcher.setMolecule(example.smiles)
      } catch {
        setValidationNote('Could not load that structure into the editor.')
        return
      }
      setSmilesText(example.smiles)
      setValidationNote(null)
      return
    }

    setSmilesText(example.smiles)
    setValidationNote(null)
    runTranslate([example.smiles])
  }

  const hasResults = rows.length > 0
  // The confidence key's open state, lifted so the empty-page layout can slide
  // the input card left and dock the 5-box side bar on the right.
  const [infoOpen, setInfoOpen] = useState(false)
  // 3+ molecules render as a table, placed BELOW the input box at full width
  // (owner instruction 2026-09-03) -- a table with two structure columns per row
  // needs the width a split column beside the input cannot give.
  // Note this drives `splitLayout` and nothing else. It used to also emit a
  // `workbench--table-below` class, which no stylesheet ever defined -- the
  // full-width-table layout it named is produced by the ABSENCE of
  // `.workbench--split`, since `.workbench` is a single column (Home.css) until
  // that modifier overrides it. The dead class was removed 2026-09-05; the flag
  // is real and stays.
  // A batch job's table also sits below at full width (owner instruction
  // 2026-11-12), so only 1-2 inline results share the row with the input.
  const tableBelow = Boolean(job) || rows.length > 2
  const splitLayout = hasResults && !tableBelow
  // Empty page with the key open: slide the card left, dock the side bar right.
  const infoAside = !hasResults && !job && infoOpen
  // Counted from the same parser the submit path uses, so the hint and the
  // behaviour can never disagree.
  // Memoised on the text, not recomputed per render: every state change in
  // this page (typing, the flare going live, a poll landing) would otherwise
  // re-split and re-trim the whole textarea, which can hold up to the job
  // layer's 10,000-molecule cap.
  const pastedCount = useMemo(() => parseSmilesLines(smilesText).total, [smilesText])
  // ONE spelling of "this submission will not answer inline". It was written
  // three ways (needsJob() in the handler, `pastedCount > MAX_ROWS` in the
  // hint, and again in the button label), which agreed only because needsJob
  // happens to be that comparison today.
  const overFastPath = needsJob(pastedCount, MAX_ROWS)
  const willStartJob = inputMode === 'file' || overFastPath
  const submitLabel = isSubmitting
    ? willStartJob
      ? 'Starting…'
      : 'Processing…'
    : willStartJob
      ? 'Start job'
      : 'Translate'
  // What the docked bar says is queued up. Derived, never a second source of
  // truth: Paste counts the same parsed lines the over-the-limit hint counts,
  // Upload reports what the PARSER found rather than the filename (a file's
  // name says nothing about how many molecules are in it), and Draw is one
  // structure or nothing. Empty string renders an empty span, which keeps the
  // bar's two-column geometry stable instead of letting the button jump left.
  const countLabel = useMemo(() => {
    // Paste only. Upload and Draw deliberately say nothing here: the drop
    // zone already reports what the parser read ("N molecules", read as CSV)
    // and repeating it in the bar is the exact two-places-for-one-file
    // duplication the zone was rebuilt to remove; Draw is one structure or
    // nothing, which the editor shows better than a number can.
    if (inputMode !== 'paste' || pastedCount === 0) return ''
    return `${pastedCount} ${pastedCount === 1 ? 'molecule' : 'molecules'}`
  }, [inputMode, pastedCount])

  return (
    <>
      {/* The hero. It carried a title and a four-line lede until 2026-09-02,
          when the owner replaced both with the wordmark and had the lede
          dropped outright (that copy still lives on About).
          The light is the real thing: vgpu's nextjs-flare (vercel-labs/vgpu,
          MIT), vendored into src/lib/flare and pointed at Orthonym's own
          wordmark -- a 48-step ray walk jittered by blue noise over a
          separable blur chain, raking light along the letter OUTLINES the way
          Next's "N" is lit. Not a glow in the middle of the card; the
          wordmark is the light source.
          It only runs where WebGPU exists and motion is welcome. Everywhere
          else the wordmark simply keeps its crimson text-shadow halo, which
          is why there is no canvas in the markup until we know. */}
      <section className="home-hero page-shell" aria-label="Introduction">
        {flare !== 'off' && (
          <canvas
            className="home-hero__flare"
            ref={flareCanvasRef}
            aria-hidden="true"
          />
        )}

        {/* When the flare is live it draws these letters itself, lit. The
            heading stays in the DOM at the same size -- it is what the flare
            is measured against, and what a screen reader and a crawler read
            -- but its ink goes transparent so the two do not double up. */}
        {/* The lockup exists for the first-load reading light (Home.css): its
            ::before is the beam, which has to ride the heading's box without
            sitting inside the heading's masks. */}
        <div className="home-hero__lockup">
        <h1
          className={
            flare === 'live' ? 'home-hero__word home-hero__word--lit' : 'home-hero__word'
          }
          ref={wordmarkRef}
        >
          {/* The second O is the mark. The letter it stands in for stays in
              the DOM under display:none, because wordmarkMetrics() reads THIS
              element's textContent to raster the flare's light source --
              take the character out and the light spells ORTHNYM. Hidden
              that way it is out of the accessibility tree too, so the mark's
              own alt is the only "O" a screen reader meets there. */}
          Orth
          <span className="home-hero__word-o">o</span>
          <img className="home-hero__mark" src="/logos/Orthonym.svg" alt="O" />
          nym
        </h1>
        </div>

        <p className="home-hero__tagline">Verified IUPAC names for Organic Structures</p>
      </section>

      {/* ONE geometry per state, and the state is "is there anything to
          show", never "which tab is open".
          It used to flip to 8fr/4fr on the Draw tab so Ketcher got the wide
          cell. Measured, that made the input card resize on every tab
          switch -- 686x881 paste, 686x720 upload, 1372x1028 draw -- while
          sitting at the left of an almost empty second column. Now: one
          centred column until there are results, then an even split, and the
          field area holds a fixed height so the tabs cannot move anything. */}
      <main
        className={`workbench${splitLayout ? ' workbench--split' : ''}${infoAside ? ' workbench--info-aside' : ''}`}
        aria-label="Translate SMILES to IUPAC names"
      >
        {fetchError && (
          <p className="workbench__alert" role="alert">
            {/* The status decides the sentence (lib/transport.js): a 503 or a
                429 is the backend answering, not the backend missing. */}
            <TransportNotice error={fetchError} />
          </p>
        )}

        {/* The input CELL: the card, and the info notch welded under it. One
            grid cell rather than two, so the notch and its drawer are the
            card's width by construction -- the key used to be a free box
            below the whole workbench, measured against nothing on the page. */}
        <div className="input-col">
        {/* The active tab's tint is set as a CSS variable on the CARD, not on
            the tab, because the card's gradient has to START with it -- that
            shared first colour is the entire folder illusion: tab and panel
            are one surface with no seam between them. One class per mode
            rather than an inline style, so every colour still lives in the
            stylesheet. */}
          {/* The tabs sit ABOVE the card, not inside it, which is what makes
            them read as tabs at all. Inside, they shared the card's tinted
            top band and the active one had no shape left -- the whole strip
            read as a coloured header bar. Outside, each tab is a discrete
            shape standing on the card's top edge, and the active one merges
            into the panel because its fill and the panel's first gradient
            stop are the same colour.

            Still radios, not buttons: a keyboard gets arrow-key movement for
            free and the current choice is announced. */}
        <div className="input-tabs" role="radiogroup" aria-label="How to give Orthonym molecules">
          <label className={inputMode === 'paste' ? 'input-tab input-tab--on' : 'input-tab'}>
            <input
              type="radio"
              name="input-mode"
              value="paste"
              checked={inputMode === 'paste'}
              onChange={() => chooseMode('paste')}
              aria-disabled={isSubmitting || undefined}
            />
            Paste
          </label>
          <label className={inputMode === 'file' ? 'input-tab input-tab--on' : 'input-tab'}>
            <input
              type="radio"
              name="input-mode"
              value="file"
              checked={inputMode === 'file'}
              onChange={() => chooseMode('file')}
              aria-disabled={isSubmitting || undefined}
            />
            Upload file
          </label>
          <label className={inputMode === 'draw' ? 'input-tab input-tab--on' : 'input-tab'}>
            <input
              type="radio"
              name="input-mode"
              value="draw"
              checked={inputMode === 'draw'}
              onChange={() => chooseMode('draw')}
              aria-disabled={isSubmitting || undefined}
            />
            Draw
          </label>
        </div>

        <section
          className={`workbench__input workbench__input--${inputMode}`}
          aria-label="Translate a SMILES string"
        >
          <form onSubmit={handleSubmit} noValidate>
            {inputMode === 'draw' ? (
              <div className="field">
                <span className="field__label">Draw a molecule</span>
                {editorState === 'error' ? (
                  <p className="workbench__note" role="alert">
                    The drawing area did not load. Reload the page to try again.
                  </p>
                ) : (
                  <iframe
                    ref={iframeRef}
                    title="Molecule drawing area"
                    className="structure-editor"
                    src="/standalone/index.html"
                    onLoad={handleFrameLoad}
                    onError={handleFrameError}
                  />
                )}
              </div>
            ) : inputMode === 'paste' ? (
              <div className="field field--framed">
                <label htmlFor="smiles-input" className="field__label">
                  SMILES &mdash; one per line
                </label>
                <textarea
                  id="smiles-input"
                  ref={smilesInputRef}
                  aria-invalid={invalidField === 'paste' || undefined}
                  aria-describedby={invalidField === 'paste' ? 'workbench-note' : undefined}
                  className="field__control"
                  /* 4, not 8: the field slot is a fixed `height: clamp(180px, 32vh,
                     320px)` (Home.css) and the textarea is `flex: 1` inside
                     it, so this is a floor rather than a size -- it stretches
                     to fill the slot. */
                  rows={4}
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="off"
                  placeholder={'CCO\nC[C@H](O)CC\nCC(C)(C)C1=CC2=C(C=C1)...'}
                  value={smilesText}
                  onChange={(event) => {
                    setSmilesText(event.target.value)
                    if (invalidField) setInvalidField(null)
                  }}
                />
                {/* Only says anything once it MATTERS. The steady-state line
                    ("up to 10 answer here directly") cost 21px on every visit
                    to explain a rule nobody had hit yet, and the page has to
                    fit one screen. */}
                {overFastPath && (
                  <p className="field__hint">
                    {pastedCount} molecules — runs as a job you can watch, stop and download.
                  </p>
                )}
              </div>
            ) : (
              <div className="field">
                <span className="field__label">A file of molecules</span>
                {/* The preview lives INSIDE the zone now. It used to be a
                    second block below it, so a landed file was described in
                    two places -- the filename in the zone, the count and the
                    caveat under it -- while the zone itself sat there as a
                    big empty rectangle with a filename in the middle of it.
                    The zone IS the manifest. */}
                <Dropzone
                  inputId="batch-file"
                  file={file}
                  preview={preview}
                  onFile={(chosen) => void acceptFile(chosen)}
                  onRemove={clearFile}
                  onReject={setValidationNote}
                  disabled={isSubmitting}
                  invalid={invalidField === 'file'}
                  describedBy={invalidField === 'file' ? 'workbench-note' : undefined}
                />
              </div>
            )}

            {/* Under every tab, so no visitor submits an inorganic compound
                expecting a coordination name. Same words as the engine README. */}
            <p className="field__hint">
              Built for organic chemistry. Inorganic compounds and metal complexes may get a limited
              name, or none.
            </p>

            {/* The switches sit SIDE BY SIDE, not stacked. The first two are
                one decision in two halves -- how hard to try (best-effort) and
                whether to prove it (verify) -- and stacking them read as two
                unrelated settings while costing ~90px of a one-screen budget.
                Strip salts (off by default) wraps onto the next line; the row
                becomes a column below 640px. */}
            <div className="workbench__switches">
              <Switch
                id="opsin-verify"
                checked={verify}
                onChange={setVerify}
                disabled={isSubmitting}
                label="OPSIN verify"
                onWord="On"
                offWord="Off"
                hint={
                  verify
                    ? 'Every name is parsed back by OPSIN and checked against your structure.'
                    : 'Faster, but no round trip runs here, so no name is marked verified.'
                }
              />

              <Switch
                id="best-effort-mode"
                checked={bestEffort}
                onChange={setBestEffort}
                disabled={isSubmitting}
                label="Best-effort mode"
                onWord="On"
                offWord="Off"
                /* Short form. The three-line version cost 115px of a 631px
                   budget; this keeps the fact that decides whether to flip the
                   switch. The detail is on About, and a best-effort RESULT now
                   names this switch itself (Tile.jsx). */
                hint={
                  bestEffort
                    ? 'Unnameable molecules get a second, broader pass.'
                    : 'Strict: no second pass. A molecule the first pass declines abstains.'
                }
              />

              <Switch
                id="strip-salts"
                checked={stripSalts}
                onChange={setStripSalts}
                disabled={isSubmitting}
                label="Strip salts"
                onWord="On"
                offWord="Off"
                hint={
                  stripSalts
                    ? 'Keeps the largest organic fragment; each result says what was removed.'
                    : 'Names the whole input, counter-ions included.'
                }
              />
            </div>

            {/* The action row sits on the card, NOT inside the input's grey
                frame -- the frame marks where you TYPE, and a button in it
                would read as part of the field. The count rides here with the
                button because it is the honest preview of what pressing it
                will do: the same `pastedCount` the over-the-limit hint uses,
                so the two can never disagree, and it names the unit rather
                than showing a bare number, since "3" beside a Translate
                button could be read as three of anything. */}
            <div className="workbench__actions">
              {/* aria-disabled, not disabled: pressing it would otherwise
                  disable the very button holding focus, and focus would fall
                  to <body>. handleSubmit refuses while a run is in flight. */}
              <button
                type="submit"
                className="btn btn--accent"
                aria-disabled={isSubmitting || undefined}
              >
                <span className={isSubmitting ? 'btn__spin' : undefined}>
                  <Icon name={isSubmitting ? 'refresh' : 'translate'} />
                </span>
                {submitLabel}
              </button>
              {countLabel && <span className="workbench__count">{countLabel}</span>}
              {job && (
                <button type="button" className="btn" onClick={startAnother}>
                  <Icon name="plus" />
                  New batch
                </button>
              )}
              {/* Always mounted: a status region that appears with its
                  message is not reliably read. Empty, it takes no room
                  (Home.css .workbench__note:empty). */}
              <p className="workbench__note" id="workbench-note" role="status">
                {validationNote && <span key={note.n}>{validationNote}</span>}
              </p>
            </div>

            <ExampleChips
              examples={examples}
              error={examplesError}
              disabled={isSubmitting}
              onPick={handleExamplePick}
            />
          </form>

          {/* 46px for a sentence pointing at a page the header nav already
              links to, on a screen that has to hold everything. */}
        </section>

        {/* Empty page: the key opens to the RIGHT, into the space beside the
            centred card. Once results share the row, that space is gone, so it
            opens downward at the bottom instead (owner instruction 2026-09-03). */}
        <ConfidenceLegend openToSide={!hasResults && !job} onOpenChange={setInfoOpen} />
        </div>

        <p className="sr-only" role="status">
          {announcement}
        </p>

        {/* An inline run is shown FIRST, next to the input it came from; a
            job panel still running stays below it rather than being thrown
            away (it holds the only Stop). A finished job panel is dropped
            by runTranslate instead. */}
        {isSubmitting ? (
          /* The inline request blocks up to 30s. A dedicated processing panel
             (animated bar + live clock) shows it is WORKING -- the empty pending
             table underneath read as a crashed site (owner instruction). */
          <ProcessingBar count={inFlight.count} verify={inFlight.verify} />
        ) : hasResults ? (
          /* 1-2 molecules read best as cards; 3+ switch to a scannable table
             with the structures inline (owner instruction 2026-09-03). A job
             (>10, or a timed-out fast path) is BatchResults, below. */
          <div className="results-col">
            <h2 className="sr-only">Results</h2>
            {rows.length > 2 ? (
              <ResultsTable rows={rows} />
            ) : (
              <SamplerGrid rows={rows} reduceMotion={reduceMotion} />
            )}
            <EngineStamp rows={rows} />
          </div>
        ) : null /* Nothing at all until there is something to show. The key
                     moved to the band at the foot of the page, and the line
                     that replaced it ("submit a molecule and each result
                     appears here") cost 214px to describe the button
                     directly above it -- on a page that has to fit one
                     screen, that space belongs to the working area. */}

        {job && (
          <BatchResults
            key={job.jobId}
            job={job}
            onForget={startAnother}
            onFinished={setFinishedJobId}
          />
        )}
      </main>
    </>
  )
}

export default Home
