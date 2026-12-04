<div align="center">

<picture>
  <source media="(max-width: 700px)" srcset="docs/readme/banner-narrow.svg">
  <img src="docs/readme/banner.svg" alt="Orthonym Web. Verified IUPAC names for organic structures. Deterministic, rule-based, every name read back by OPSIN." width="100%">
</picture>

<br>

<a href="https://orthonym.decimer.ai"><img src="docs/readme/try.svg" alt="Try Orthonym" height="48"></a>&nbsp;&nbsp;<a href="#run-it-yourself"><img src="docs/readme/run.svg" alt="Run it yourself" height="48"></a>

<br>

**An organic structure goes in. An IUPAC name comes out, with the confidence it has actually earned.**

[![Paper](https://img.shields.io/badge/paper-ChemRxiv-c41e3a?style=flat-square)](https://doi.org/10.26434/chemrxiv.15009769/v1)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-1a1a1a?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/Steinbeck-Lab/Orthonym-Web?style=flat-square&color=1a1a1a&label=release)](https://github.com/Steinbeck-Lab/Orthonym-Web/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/Steinbeck-Lab/Orthonym-Web/ci.yml?branch=main&style=flat-square&label=ci&color=2f6b28)](https://github.com/Steinbeck-Lab/Orthonym-Web/actions/workflows/ci.yml)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.23036568-1a1a1a?style=flat-square)](https://doi.org/10.5281/zenodo.23036568)

<sub><a href="#how-every-name-is-checked">How it works</a> &nbsp;·&nbsp; <a href="#six-tools-one-engine">The tools</a> &nbsp;·&nbsp; <a href="#run-it-yourself">Run it</a> &nbsp;·&nbsp; <a href="#the-paper">The paper</a> &nbsp;·&nbsp; <a href="#how-to-cite">Cite</a></sub>

</div>

## How every name is checked

<picture>
  <source media="(max-width: 700px)" srcset="docs/readme/roundtrip-narrow.svg">
  <img src="docs/readme/roundtrip.svg" alt="The round trip for caffeine. Your structure goes to the Orthonym engine, which writes the name 1,3,7-trimethyl-3,7-dihydro-1H-purine-2,6-dione. OPSIN reads that name back into a structure. The InChIKey of your structure and the InChIKey of what OPSIN read are both RYYVLZVUVIJVGH-UHFFFAOYSA-N, so the name is shown as a verified Preferred IUPAC Name. Below, the five tiers every verdict can land on: PIN, fallback, best effort, no name, error." width="100%">
</picture>

**Deterministic.** Orthonym names structures with **the Orthonym engine**, which is rule-based:
no neural network, no sampling. The same structure always gets the same name.

**Checked.** Every name is handed to [OPSIN](https://github.com/dan2097/opsin), which never saw
your structure, and parsed back. The two structures are compared by full InChIKey, and the
result is shown next to the name.

**Honest.** The verdict lands on one of five tiers, drawn as a mark under the name wherever it
appears. The shape of the mark carries the tier and the colour only agrees, so the five stay five
in greyscale and for every common colour deficiency.

## Six tools, one engine

<a href="https://orthonym.decimer.ai">
<picture>
  <source media="(max-width: 700px)" srcset="docs/readme/tools-narrow.svg">
  <img src="docs/readme/tools.svg" alt="Six tools, each shown on a real molecule. Explain: in caffeine's name, 1,3,7-trimethyl-3,7-dihydro-1H-purine-2,6-dione, the part 2,6-dione is pointed at and its two C=O groups light up in the structure. Check: the SMILES of L-alanine with the name D-alanine gives the verdict Same skeleton; stereo or isotopes differ, because the two InChIKeys differ only in their stereo block. Compare: propan-1-ol against propan-2-ol, with the locants 1 and 2 marked as the parts the other name does not have. Classroom mode: caffeine's name with the first five of fifteen parts shown and the rest hidden. Name to structure: 2-(acetyloxy)benzoic acid parsed by OPSIN into aspirin. Batch jobs: .sdf, .mol, .csv or SMILES in, CSV or SDF out, every row on one of five tiers." width="100%">
</picture>
</a>

<p align="center"><sub>
<a href="https://orthonym.decimer.ai/">Translate</a> &nbsp;·&nbsp;
<a href="https://orthonym.decimer.ai/from-name">Name → Structure</a> &nbsp;·&nbsp;
<a href="https://orthonym.decimer.ai/explain">Explain</a> &nbsp;·&nbsp;
<a href="https://orthonym.decimer.ai/check">Check</a> &nbsp;·&nbsp;
<a href="https://orthonym.decimer.ai/compare">Compare</a> &nbsp;·&nbsp;
<a href="https://orthonym.decimer.ai/about">About</a>
</sub></p>

**Translate** names up to ten molecules at once, from SMILES, a drawing in Ketcher or an `.sdf`,
`.mol` or `.csv` file; more run as a job with progress, a tally by tier and a CSV or SDF download.
An opt-in switch strips salts, names the largest organic fragment and says what it removed.
**Check** never calls a name correct: its verdict is about structure only, and it sits beside
the name Orthonym would give. **About** has a live board of the service's health and the citation
for the engine version the site runs.

Built on [the Orthonym engine](#the-engine) · [OPSIN](https://github.com/dan2097/opsin) (a pinned main-branch commit, see [INSTALL.md](INSTALL.md#the-orthonym-engine-dependency)) ·
[RDKit](https://www.rdkit.org/) · [CDK 2.12](https://cdk.github.io/) ·
[Ketcher](https://github.com/epam/ketcher) · FastAPI · Celery · Redis · React 19

## See it working

<img src="docs/screenshots/results.png" alt="Six molecules on the Translate page, one per state: ethanol, a Preferred IUPAC Name; a fused polycyclic, a verified fallback; retinol, a best-effort name from the general engine; sphingosine, a name not checked here because no round-trip result came back; uranium trioxide, not named; and an unreadable SMILES, an error." width="100%">

<sub>Real results from the Translate page: one molecule for every state a result can be in.</sub>

## Scope: organic chemistry

Orthonym is built for organic structures. It follows the IUPAC recommendations for organic chemistry (the
2013 "Blue Book"), and it names many organometallic compounds by them (diethylzinc, ferrocene). It does
not implement inorganic or coordination nomenclature (the IUPAC "Red Book"); it uses only a few name forms
that inorganic chemists also use (iron(III) chloride, trichlorido(methyl)titanium).

Inorganic compounds and metal complexes often still get a name. What to expect:

- Many simple salts, acids and hydrides get their usual names (sodium chloride, sulfuric acid, ammonia).
- A metal complex usually gets a list of its parts or a salt-style name, not a coordination name. Cisplatin
  drawn without its geometry is ammonia—chloride—platinum(2+) (2/2/1), a name that fits transplatin too.
- Some other inorganic compounds get an organic-style name: silicon dioxide is 1,3-dioxa-2-silapropa-1,2-diene.
- Many are declined (F[Xe]F, or cisplatin drawn with its geometry).

Each such name is checked: OPSIN reads most of them back to the same atoms and charges, and `--provenance`
shows how. But the check cannot see which atom a metal is bonded to, or the geometry around it. A name of a
compound without carbon never carries the PIN label.

## When it cannot name a molecule

<img src="docs/screenshots/report.png" alt="A result card for uranium trioxide: Could not confidently name this, the formula O3U, and a Report SMILES on GitHub button" width="100%">

It says so, and declines rather than guess. The card then offers **Report SMILES on GitHub**,
which opens a new issue here with the SMILES, the engine's reason and the settings already
filled in. The label names what leaves the page, and the privacy policy says exactly what the
link carries.

## Run it yourself

```bash
docker compose up -d --build        # redis, backend, two workers, frontend
open http://localhost:8080
```

Wait for a worker to report a live JVM. Until one does, Orthonym refuses to name anything, on
purpose: a name it cannot check is a name it will not serve.

```bash
curl -s http://127.0.0.1:8000/api/health
# {"status":"OK","opsin":"available"}
```

Deployment, sizing profiles and the batch-job API are in **[INSTALL.md](INSTALL.md)**.

## The paper

<a href="https://doi.org/10.26434/chemrxiv.15009769/v1">
<picture>
  <source media="(max-width: 700px)" srcset="docs/readme/paper-narrow.svg">
  <img src="docs/readme/paper.svg" alt="The paper: Orthonym: verified IUPAC names for chemical structures in the wild. Kohulan Rajan, Achim Zielesny, Christoph Steinbeck. ChemRxiv preprint, October 2026, doi 10.26434/chemrxiv.15009769/v1. Read the paper." width="100%">
</picture>
</a>

## How to cite

If you use Orthonym, please cite the paper:

> Rajan, K., Zielesny, A., & Steinbeck, C. (2026, October). Orthonym: verified IUPAC names for
> chemical structures in the wild. *ChemRxiv*. https://doi.org/10.26434/chemrxiv.15009769/v1

```bibtex
@article{rajan2026orthonym,
  author  = {Rajan, Kohulan and Zielesny, Achim and Steinbeck, Christoph},
  title   = {Orthonym: verified IUPAC names for chemical structures in the wild},
  journal = {ChemRxiv},
  year    = {2026},
  month   = {10},
  note    = {Preprint},
  doi     = {10.26434/chemrxiv.15009769/v1},
  url     = {https://doi.org/10.26434/chemrxiv.15009769/v1}
}
```

<details>
<summary><b>Citing the software</b>: the Orthonym engine and this web app each have a Zenodo DOI</summary>

<br>

**The engine.** Cite [10.5281/zenodo.23044199](https://doi.org/10.5281/zenodo.23044199) and give
the version you ran. The About page of the running site gives this entry with its engine version
and commit filled in.

```bibtex
@software{orthonym,
  author  = {Rajan, Kohulan and Zielesny, Achim and Steinbeck, Christoph},
  title   = {Orthonym},
  doi     = {10.5281/zenodo.23044199},
  url     = {https://github.com/Steinbeck-Lab/Orthonym},
  license = {MIT}
}
```

**This web app.** Cite [10.5281/zenodo.23036568](https://doi.org/10.5281/zenodo.23036568). That
DOI covers every release and resolves to the latest; each release also has its own DOI, listed on
the [Zenodo record](https://doi.org/10.5281/zenodo.23036568).

> Rajan, K., Zielesny, A., & Steinbeck, C. *Orthonym-Web* [Computer software]. Zenodo.
> https://doi.org/10.5281/zenodo.23036568

```bibtex
@software{orthonym_web,
  author    = {Rajan, Kohulan and Zielesny, Achim and Steinbeck, Christoph},
  title     = {Orthonym-Web},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.23036568},
  url       = {https://doi.org/10.5281/zenodo.23036568}
}
```

</details>

GitHub's **Cite this repository** button, built from [`CITATION.cff`](CITATION.cff), gives the
paper in APA and BibTeX, and lists the software and the Orthonym engine it builds on.

## The engine

This repository, Orthonym-Web, is the web app. Its naming engine, **the Orthonym engine**, lives
in its own repository, [Steinbeck-Lab/Orthonym](https://github.com/Steinbeck-Lab/Orthonym), and
the backend installs it from that repository's `main` branch. See
[the Orthonym engine dependency](INSTALL.md#the-orthonym-engine-dependency).

It is not STOUT-V2 in a browser: that neural model is a separate, unrelated project. Nothing here
samples, and nothing here is a language model.

## Licence

MIT, see [LICENSE](LICENSE). Bundled third-party components keep their own licences, two of them
under copyleft terms; the running site lists all of them on its Terms page, and
`backend/vendor/cdk/NOTICE` records CDK's provenance and checksum.

<div align="center">
<br>
<sub>Made with <img src="docs/readme/cup.svg" alt="coffee" height="14"> by <a href="https://kohulanr.com">Kohulan Rajan</a> at</sub>
<br><br>
<a href="https://www.beilstein-institut.de/en/"><img src="docs/readme/beilstein.svg" alt="Beilstein-Institut" height="44"></a>
<img src="docs/readme/brush-x.svg" alt="and" height="44">
<a href="https://cheminf.uni-jena.de"><img src="docs/readme/steinbeck.svg" alt="Steinbeck Lab, Friedrich Schiller University Jena" height="44"></a>
<br><br>
<picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: dark)" srcset="docs/readme/collab-line-narrow-dark.svg">
  <source media="(max-width: 700px)" srcset="docs/readme/collab-line-narrow.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/collab-line-dark.svg">
  <img src="docs/readme/collab-line.svg" alt="An official collaboration for open science" width="560">
</picture>
</div>
