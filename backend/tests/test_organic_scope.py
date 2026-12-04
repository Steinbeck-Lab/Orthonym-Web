"""The result card's "built for organic structures" line (ResultItem.organic_scope_note).

Named by the real engine, so the tier is the one the site would show.
"""

import pytest

from app.orthonym_service import translate_one
from app.schemas import ResultItem


@pytest.mark.parametrize("smiles, note", [
    ("CC(=O)[O-].[Na+]", False),  # sodium acetate: a metal, but a verified PIN
    ("[Na+].[Cl-]", True),        # sodium chloride: no carbon
    ("CC[Zn]CC", True),           # diethylzinc: a metal, not a PIN
])
def test_the_scope_note_follows_structure_and_tier(smiles, note):
    item = translate_one(smiles, best_effort=True, depict=False)
    assert item.name
    assert item.model_dump()["organic_scope_note"] is note
    # A cached row is read back from this JSON and must agree.
    assert ResultItem.model_validate_json(item.model_dump_json()).organic_scope_note is note


def test_a_row_without_a_name_gets_no_note():
    assert ResultItem(smiles="[Na+].[Cl-]", status="error").organic_scope_note is False
