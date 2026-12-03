---
name: QC evidence
about: Quality Control's check of one release candidate. Its link is the qc_evidence for the Deploy release workflow.
title: "QC evidence: <version>"
labels: qc-evidence
---

<!-- Open this issue only after every case was run. Do not edit it afterwards: a new check is a new issue.
     See aim/tenure/verification/tenure.verification.aim (Record: Evidence, Record: QualityGate).

     Deploy release reads this issue (deploy/check-evidence.js, tenure.release EVIDENCE-FORM) and delivers only when
     - the title names the version, and the issue carries the label qc-evidence and was opened by a team member,
     - the three lines below are filled in exactly in this form, each once, and the verdict is Passed,
     - Digest is the digest of the image that was checked (from the summary of the Build image run),
     - every row of Cases with Blocking = yes has the outcome Passed,
     - the text was never edited after the issue was opened. -->

```text
Version: <12-char version identifier>
Digest: sha256:<64 hex characters>
Verdict: <Passed or Failed>
```

| | |
| --- | --- |
| Source revision | `<full commit SHA>` |
| Checked at | `<YYYY-MM-DD HH:MM, time zone>` |
| Checked by | `<name or agent>` |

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
