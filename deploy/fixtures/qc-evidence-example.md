<!-- The Evidence format Deploy release reads (deploy/check-evidence.js, tenure.release EVIDENCE-FORM),
     shown as a filled-in example. The values are examples. This is a proposal to Quality Control to
     adopt in .github/ISSUE_TEMPLATE/qc-evidence.md; Quality Control owns that template and its gates.

     Deploy release delivers only when
     - the issue title names the version, the issue carries the label qc-evidence and was opened by a
       team member other than the Deployer who starts the delivery,
     - the three lines below appear exactly in this form, each once, and the verdict is Passed,
     - Digest is the digest of the image that was checked (from the summary of the Build image run),
     - every row of Cases with Blocking = yes has the outcome Passed (which gates are listed and which
       are blocking is Quality Control's decision),
     - the text was never edited after the issue was opened.
     Text inside these comment marks is ignored by the check. -->

```text
Version: 668e2e12323c
Digest: sha256:abababababababababababababababababababababababababababababababab
Verdict: Passed
```

| | |
| --- | --- |
| Source revision | `668e2e12323c0000000000000000000000000000` |
| Checked at | `2026-12-03 10:00, CET` |
| Checked by | `qc-member` |

## Cases

| Gate | Blocking | Outcome | Seed / settings | Expected | Seen | Recording |
| --- | --- | --- | --- | --- | --- | --- |
| unit-tests | no | Passed | | | | |
| image-contract | yes | Passed | | | | |
| version-visible | yes | Passed | | | | |
| win-case | yes | Passed | | | | |
| loss-case | yes | Passed | | | | |
| sabotage-case | no | Passed | | | | |

## Findings

Links to the "QC finding" issues for every failed gate.
