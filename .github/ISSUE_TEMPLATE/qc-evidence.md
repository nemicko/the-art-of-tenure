---
name: QC evidence
about: Quality Control's check of one release candidate. Its link is the qc_evidence for the Deploy release workflow.
title: "QC evidence: <version>"
labels: qc-evidence
---

<!-- Open this issue only after every case was run. Do not edit cases or verdict afterwards: a new check is a new issue.
     See aim/tenure/verification/tenure.verification.aim (Record: Evidence, Record: QualityGate). -->

| | |
| --- | --- |
| Version | `<12-char version identifier>` |
| Source revision | `<full commit SHA>` |
| Image digest | `ghcr.io/…@sha256:…` |
| Checked at | `<YYYY-MM-DD HH:MM, time zone>` |
| Checked by | `<name or agent>` |
| **Verdict** | **Passed / Failed** |

## Cases

One line per gate of the stages Build and Candidate. Outcome: Passed, Failed or Not run. The verdict is Passed only when every blocking gate passed.

| Gate | Blocking | Outcome | Seed / settings | Expected | Seen | Recording |
| --- | --- | --- | --- | --- | --- | --- |
| unit-tests | no | | | | | |
| image-contract | yes | | | | | |
| version-visible | yes | | | | | |
| name-entry | yes | | | | | |
| controls | yes | | | | | |
| room-flow | yes | | | | | |
| weapons | yes | | | | | |
| allies | yes | | | | | |
| win-case | yes | | | | | |
| loss-case | yes | | | | | |
| impostor-case | yes | | | | | |
| jam-case | yes | | | | | |
| sabotage-case | no | | | | | |
| sabotage-pace | no | | | | | |
| result-case | yes | | | | | |
| fresh-rounds | yes | | | | | |

## Findings

Links to the "QC finding" issues for every failed gate.
