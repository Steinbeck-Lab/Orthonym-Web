"""Pydantic request/response models for the Orthonym API.

Field names and shapes are fixed by the Orthonym API contract — do not
rename or restructure these without updating the contract and the
frontend that depends on it.
"""

from typing import Literal, Optional

# ponytail: a private engine name. A rename fails this import at boot and
# turns CI red, which is the signal to follow it.
from orthonym.input_mol import _NON_METALS
from pydantic import BaseModel, Field, computed_field
from rdkit import Chem

from .engine_info import ENGINE_COMMIT, ENGINE_VERSION, OPSIN_VERSION
from .name_check import MAX_CLAIMED_NAME_LENGTH, Verdict


Status = Literal["pin", "fallback", "best_effort", "abstain", "error"]


# The two statuses that ASSERT an OPSIN round-trip actually happened.
#
# One definition, because it is one invariant: orthonym_service refuses to
# SERVE such a row without proof, and name_cache refuses to PERSIST one. Those
# were separate hand-copied sets, and adding a future verified tier to one and
# not the other reproduces exactly the C3 bug the pair exists to close, in
# whichever half was missed. schemas is the only module both already import.
#
# frontend/src/lib/statuses.js keeps its own copy -- it cannot import
# Python -- the same accepted cross-language mirror as NAMED_STATUSES there.
VERIFIED_STATUSES = frozenset({"pin", "fallback"})
# The engine tiers classify() maps to those statuses. A row keeps its tier when
# orthonym_service demotes its STATUS for a missing round trip, so the tier is
# what still shows that a verified claim was made (name_cache reads it).
VERIFIED_TIERS = frozenset({"pin_verified", "systematic_verified", "pin_unverified"})

# The limit_codes THIS APP assigns (lowercase; the engine's own are
# uppercase, e.g. UNNAMEABLE). frontend/src/lib/github.js keys "Report SMILES
# on GitHub" on them, so they are defined once, here, beside the other
# cross-language mirror: an engine crash, a batch chunk that ran out of time,
# and an abstain the caller's best-effort switch forced on a name the engine
# had found.
ENGINE_ERROR = "engine_error"
TIMEOUT = "timeout"
WITHHELD_UNCHECKED = "withheld_unchecked"
# best-effort off, and the round trip RAN and read back another molecule.
ROUNDTRIP_MISMATCH = "roundtrip_mismatch"
# The Orthonym engine's own tier labels, from Orthonym.name_tiered's docstring. The
# earlier T1/T3/T4/T5 codes were replaced upstream by these names; there is
# no T-code anywhere in the engine any more. `pin_unverified` is a name in PIN
# form that only a breadth producer built; it round-trips, but its preferred
# status is not certified. name_tiered's docstring still calls it reserved,
# but the engine assigns it, and classify() maps it to "fallback" -- never to
# "pin". Every tier ships as the engine gave it (orthonym_service.py).
Tier = Literal[
    "pin_verified",
    "systematic_verified",
    "best_effort",
    "abstain",
    "pin_unverified",
]
ExpectedStatus = Literal["pin", "fallback", "abstain"]


class TranslateRequest(BaseModel):
    smiles: list[str]
    # Best-effort mode. True (the default, and the app's shipped behaviour)
    # lets a molecule the primary namer abstained on be retried against the
    # escalated namer, which may return a best-effort name from the general
    # engine (engine tier `best_effort`, surfaced as status "best_effort").
    # False stops after the primary pass, so such a molecule comes back as an
    # honest abstain instead. (The primary pass can still give tier
    # best_effort to a name no round trip verified; see orthonym_service.)
    best_effort: bool = True
    # OPSIN round-trip verification. True (the default, and the app's shipped
    # behaviour) parses every produced name back through OPSIN and compares
    # full InChIKeys, which is what earns a result the "pin" or "fallback"
    # status. False skips that check.
    #
    # Turning it off does NOT quietly relax the statuses -- it costs every name
    # its verified status, automatically, through the machinery that was
    # already there: with no round trip, `roundtrip_smiles` is None, and
    # orthonym_service's existing downgrade demotes any verified status to
    # "best_effort", keeping the engine's tier (or, with best_effort=False, to
    # an honest abstain). So the
    # switch cannot produce a name that CLAIMS more than was checked. That is
    # the point of exposing it at all: PRODUCT.md principle 1 says determinism
    # must be provable, and being able to turn the proof off and watch every
    # claim downgrade is a stronger demonstration than a paragraph saying so.
    verify: bool = True
    # Opt-in: name only the largest organic fragment (app/salts.py). The row
    # then says what was removed (stripped_from, removed).
    strip_salts: bool = False


def outside_organic_scope(smiles: str, name: Optional[str], tier: Optional[str]) -> bool:
    """Whether a named row gets the result card's "built for organic
    structures" line: the structure has no carbon or has a metal, and the name
    is not a verified PIN. The metal test is the engine's own non-metal set,
    so this file adds no chemistry of its own."""
    if not name or tier == "pin_verified":
        return False
    mol = Chem.MolFromSmiles(smiles, sanitize=False)
    if mol is None:
        return False
    elements = {atom.GetAtomicNum() for atom in mol.GetAtoms()} - {0}
    return 6 not in elements or bool(elements - _NON_METALS)


class ResultItem(BaseModel):
    smiles: str
    status: Status
    name: Optional[str] = None
    tier: Optional[Tier] = None
    formula: Optional[str] = None
    limit_code: Optional[str] = None
    error: Optional[str] = None
    # Populated for status in (pin, fallback, best_effort); null for
    # abstain/error. See app/depiction.py.
    depiction_svg: Optional[str] = None
    # Visible OPSIN round-trip proof (independent of the engine's own
    # internal SELF-01 gate -- uses the engine's own opsin_parse(), the same
    # vendored jar/JVM as SELF-01). Populated whenever that check ran on a
    # named row; null for abstain/error, and on a best_effort row demoted
    # because no round trip ran.
    roundtrip_smiles: Optional[str] = None
    roundtrip_match: Optional[bool] = None
    # Set only when salt stripping removed something: the SMILES as typed, and
    # the fragments taken off it. `smiles` is then the fragment that was named.
    stripped_from: Optional[str] = None
    removed: Optional[str] = None
    # Salt stripping was asked for but could not run (RDKit cannot read the
    # structure), so the whole input was named.
    strip_skipped: bool = False
    # The engine that named this row. The default is the process building the
    # row, which is always the worker that ran the engine: the API process
    # only re-validates the worker's dict, which already carries both keys. A
    # cached row is never served across engines (name_cache keys on them).
    # opsin_version: the OPSIN of that worker, "2.9.0" or "main <commit7>".
    opsin_version: Optional[str] = OPSIN_VERSION
    engine_version: str = ENGINE_VERSION
    engine_commit: Optional[str] = ENGINE_COMMIT

    # Derived, not stored: a cached row recomputes it, so no cache key bump.
    @computed_field
    @property
    def organic_scope_note(self) -> bool:
        return outside_organic_scope(self.smiles, self.name, self.tier)


class TranslateResponse(BaseModel):
    results: list[ResultItem]


class HealthResponse(BaseModel):
    status: str
    # Whether at least one Celery worker has reported a live JVM. See
    # app.redis_store.any_worker_has_opsin -- this is what "OK" versus
    # "DEGRADED" is actually reporting on, and what makes every naming
    # endpoint 503 rather than serving a name whose tier SELF-01 never checked.
    opsin: str
    # orthonym.__version__, and the git commit when the install recorded one.
    # The engine tracks main, so two builds can share a version.
    engine_version: str
    engine_commit: Optional[str] = None
    # The OPSIN the engine names with: "2.9.0" or "main <commit7>".
    opsin_version: Optional[str] = None


class ExampleItem(BaseModel):
    label: str
    smiles: str
    expected_status: ExpectedStatus


class ExamplesResponse(BaseModel):
    examples: list[ExampleItem]


class OpsinWarning(BaseModel):
    # OPSIN's OpsinWarningType name, verbatim: APPEARS_AMBIGUOUS or
    # STEREOCHEMISTRY_IGNORED in OPSIN 2.9.0.
    type: str
    message: str


class NameCheckRequest(BaseModel):
    smiles: str = Field(min_length=1, max_length=2000)
    name: str = Field(min_length=1, max_length=MAX_CLAIMED_NAME_LENGTH)


class NameCheckResponse(BaseModel):
    """Does `name` describe `smiles`? A verdict about STRUCTURE only (see
    app/name_check.py), with the engine's own name and tier beside it."""

    verdict: Verdict
    verdict_text: str
    claimed_smiles: Optional[str] = None
    input_inchikey: Optional[str] = None
    claimed_inchikey: Optional[str] = None
    # None: OPSIN's warnings could not be read (name_check.warnings_or_none);
    # [] means OPSIN raised none.
    warnings: Optional[list[OpsinWarning]] = []
    claimed_svg: Optional[str] = None
    input_svg: Optional[str] = None
    engine: ResultItem


class IupacToSmilesResponse(BaseModel):
    # OPSIN's own output, kept verbatim. NOT replaced by the canonical form:
    # the string a tool actually produced is information, and normalising it
    # away silently loses it. Same reasoning as commit 170174b's as-typed
    # decision on the naming direction.
    smiles: Optional[str] = None
    # RDKit's canonical form of the same molecule, so a caller can compare.
    canonical_smiles: Optional[str] = None
    # All four below are Optional and default to None because none of them is
    # total: RDKit's InChI writer declines some inputs, and 2D coordinate
    # generation can fail. A molecule that loses one identifier still returns
    # the others rather than becoming an error row.
    inchi: Optional[str] = None
    inchikey: Optional[str] = None
    # 2D V2000 molblock, the payload of the SDF download.
    molblock: Optional[str] = None
    depiction_svg: Optional[str] = None
    # OPSIN parsed the name but warned: the structure is the one OPSIN chose,
    # not the only one the name can mean. Empty on a clean parse and a failure;
    # None when the warnings could not be read (name_check.warnings_or_none).
    warnings: Optional[list[OpsinWarning]] = []
    error: Optional[str] = None


NodeKind = Literal[
    "substituent", "parent", "suffix",
    "locant", "multiplier", "stereo", "hydro", "indicated_h", "token",
]


class ExplainNode(BaseModel):
    """One written piece of the name (spec §5). Part kinds (substituent,
    parent, suffix) own a disjoint slice of the heavy atoms and together own
    all of them; every other kind owns nothing and only lights atoms."""

    id: str
    parent: Optional[str] = None
    kind: NodeKind
    label: str
    # [start, end) into ExplainResponse.name, or None when no position could
    # be proven ("not placed in the name"). Spans never cross.
    span: Optional[list[int]] = None
    copies: int = 1
    owns: list[int] = []
    lights: list[int] = []
    # SMILES-in only: the atoms could not be pinned on the user's molecule.
    # The text, label and line stay.
    atoms_unmapped: bool = False
    line: str


class ExplainResponse(BaseModel):
    smiles: str
    name: Optional[str] = None
    # Raw inline SVG markup (NOT a data: URI); null when it could not be drawn.
    svg: Optional[str] = None
    # Pixel coordinates of every heavy atom in `svg`, from the SAME drawer.
    atom_points: list[list[float]] = []
    total_atoms: int = 0
    nodes: list[ExplainNode] = []
    error: Optional[str] = None
    # The OPSIN that read the name: set by the worker that traced it
    # (app/explain.py), since this model is built in the API process.
    opsin_version: Optional[str] = None


# "cancelled" is terminal like done/failed: redis_store.begin_chunk refuses to
# start another chunk for any of the three. There is still deliberately no
# "expired" -- an expired job's meta key is gone, so there is nothing left to
# report a status from (see section 10 of the design spec).
JobState = Literal["queued", "running", "done", "failed", "cancelled"]


class BatchRow(BaseModel):
    """One molecule's result inside a batch job.

    Deliberately NOT a ResultItem: no depiction_svg. At roughly 5 kB per
    row an SVG would make a 5,000-row job 25-50 MB in Redis instead of
    2-5 MB. The frontend fetches a picture per row from /api/depict.
    """

    index: int
    input: str
    input_id: Optional[str] = None
    smiles: Optional[str] = None
    name: Optional[str] = None
    status: Status
    # The engine's own tier, as on ResultItem. None on a row from a job made
    # before rows stored it -- an export writes it empty, never guessed.
    tier: Optional[Tier] = None
    roundtrip_smiles: Optional[str] = None
    roundtrip_match: Optional[bool] = None
    formula: Optional[str] = None
    limit_code: Optional[str] = None
    error: Optional[str] = None
    # A name-check job's row (app/name_check.py): the name the visitor gave,
    # the verdict on STRUCTURE, and what OPSIN read the name as. None on a
    # naming job's row.
    claimed_name: Optional[str] = None
    verdict: Optional[Verdict] = None
    verdict_text: Optional[str] = None
    claimed_smiles: Optional[str] = None
    # OPSIN's warnings on the claimed name, "TYPE: message; ...", or None.
    opsin_warnings: Optional[str] = None
    # As on ResultItem: set only when salt stripping removed something.
    stripped_from: Optional[str] = None
    removed: Optional[str] = None
    strip_skipped: bool = False
    # As on ResultItem: built in the batch worker, so the engine that named it.
    opsin_version: Optional[str] = OPSIN_VERSION
    engine_version: str = ENGINE_VERSION
    engine_commit: Optional[str] = ENGINE_COMMIT


# Every BatchRow field a download writes, in file order: the CSV columns, and
# (minus the index and the SMILES the molblock carries) the SD tags. One list,
# so the two exports cannot drift apart again.
# New fields go just before the engine pair, so every older CSV column keeps
# its position for a script that reads by position.
EXPORT_FIELDS: list[str] = [
    "index", "input", "input_id", "smiles", "name", "status",
    "roundtrip_smiles", "roundtrip_match", "formula", "limit_code", "error",
    "stripped_from", "removed",
    "claimed_name", "verdict", "verdict_text", "claimed_smiles", "opsin_warnings",
    "tier", "strip_skipped", "opsin_version",
    "engine_version", "engine_commit",
]


class JobOptions(BaseModel):
    """How a batch job is named: every switch a job is created with, in one
    place, so a new switch is one field here rather than a new argument on
    every function a job passes through. redis_store.create_job stores them
    and GET /api/jobs/{id} echoes them."""

    best_effort: bool = True
    verify: bool = True
    # "check": a smiles,name CSV whose rows get a name-check verdict.
    kind: Literal["name", "check"] = "name"
    strip_salts: bool = False


class JobEnvelope(BaseModel):
    """Returned when work did not finish inside FAST_PATH_TIMEOUT, and by
    POST /api/jobs. Callers tell it apart from a completed response by the
    presence of job_id.
    """

    job_id: str
    molecule_count: int
    status: JobState
    # The ONLY time this is ever returned. Whoever submitted the job holds it;
    # anyone who is merely shown a results URL does not, which is the whole
    # point (audit item delete-no-ownership). Without accounts this is the
    # available notion of ownership: possession of a secret the server issued
    # once, to the submitter, over the same response.
    owner_token: str


class JobStatusResponse(BaseModel):
    job_id: str
    status: JobState
    total: int
    done: int
    failed: int
    # Rows so far, by confidence tier -- keys are Status values. Reported
    # SEPARATELY from `failed` and never summed into it: `failed` is a row
    # the engine could not produce, while an "abstain" is the engine
    # correctly declining to guess. A tier with no rows is absent rather
    # than 0, so "none yet" and "counted, none found" stay distinguishable.
    counts: dict[str, int] = {}
    created_at: int
    expires_at: int
    # The switches the job was named with (redis_store.create_job). None for
    # a job created before they were recorded.
    best_effort: Optional[bool] = None
    verify: Optional[bool] = None
    strip_salts: Optional[bool] = None
    # "check" for a name-check job (rows carry a verdict), else "name".
    kind: Literal["name", "check"] = "name"


class JobResultsResponse(BaseModel):
    job_id: str
    offset: int
    limit: int
    # The DECLARED molecule count from submission.
    total: int
    # The rows actually retrievable. Equals `total` on a done job; short of
    # it on a failed one. Paginate against this, not `total`.
    retrievable: int
    # The rows the `status` filter kept: equal to `retrievable` with no
    # filter. Paginate a filtered view against this.
    matched: int
    rows: list[BatchRow]


class DepictResponse(BaseModel):
    depiction_svg: Optional[str] = None
    error: Optional[str] = None


class ParsePreviewRow(BaseModel):
    """One molecule as PARSED, before anything has been named.

    Deliberately NOT a BatchRow: it has no `status`. A preview row has no
    tier, and borrowing the tier vocabulary would put "the engine honestly
    refused" (abstain) and "naming was never attempted" into the same value
    of the one field PRODUCT.md forbids conflating -- and the frontend would
    draw the abstain rule under a molecule nothing has judged yet.
    """

    index: int
    input: str
    input_id: Optional[str] = None
    smiles: Optional[str] = None
    error: Optional[str] = None


class ParsePreviewResponse(BaseModel):
    """A count and a SAMPLE, not a validation.

    `molecule_count` is structural and covers the whole input, but `sample`
    and `errors` come from parsing only the first PREVIEW_SAMPLE records
    (app.jobs_api). An empty `errors` therefore means "no errors in the first
    few", NOT "this file is clean" -- a UI that presents it as the latter will
    tell a user their file is fine and then fail on row 6.

    Audit item parse-preview-partial-validation: README and the design spec
    both described this endpoint as validating the upload, which it has never
    done.
    """

    format: str
    molecule_count: int
    # First 5 of each, so a 10,000-molecule paste does not return 10,000 rows
    # before the user has agreed to run anything.
    sample: list[ParsePreviewRow]
    errors: list[str]
