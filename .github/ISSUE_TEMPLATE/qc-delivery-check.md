---
name: QC delivery check
about: Quality Control's check of the shared browser URL after a delivery.
title: "QC delivery check: <version>"
labels: qc-delivery
---

<!-- Open this issue only after every case was run. See aim/tenure/verification/tenure.verification.aim (Record: DeliveryCheck, Process: CheckDelivery). -->

| | |
| --- | --- |
| Version | `<12-char version identifier>` |
| Image digest | `ghcr.io/…@sha256:…` |
| Evidence | `<link to the QC evidence issue>` |
| Release | `<link to the GitHub Release written by Deploy release>` |
| Checked at | `<YYYY-MM-DD HH:MM, time zone>` |
| Checked by | `<name or agent>` |
| **Verdict** | **Passed / Failed** |

## Cases

| Gate | Blocking | Outcome | Expected | Seen |
| --- | --- | --- | --- | --- |
| same-digest | yes | | Running image digest = digest in the Evidence | |
| live-version | yes | | Game and `/version.json` show the version; a round starts | |
| results-kept | yes | | Result recorded before the delivery is still in the leaderboard | |

## Findings

Links to the "QC finding" issues for every failed gate. A failed delivery check goes to Deployment, which decides on a rollback.
