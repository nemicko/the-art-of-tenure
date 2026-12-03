---
name: Handoff request
about: A role asks another role for something its work package needs (Record Handoff in tenure.rotation_4).
title: "Handoff <row id>: <what> for <package id>"
labels: handoff
---

<!-- Add the label of the role that must give: development-assets, development-online, quality-control, deployment, management or game-design. -->
<!-- One issue per row of Record Handoff. Do not open a second one for the same row. -->

| | |
| --- | --- |
| Row | `<id of the row in tenure.rotation_4#Record:Handoff, e.g. H6>` |
| Giver | `<role that gives>` |
| Receiver | `<role that asks>` |
| For package | `<id in Record WorkPackage, e.g. O5>` |
| Needed because | `<the depends entry or the check that fails without it>` |

## What I need

The `gives` text of the row, in words the giver can act on.

## Ready when

The `ready_when` check of the row. I run it myself before I set the row to `Received`.

## What I do meanwhile

The packages or parts of my package that do not depend on this row. If there are none, my package is `Blocked` with this row id.

## Answer from the giver

Link to the pull request that sets the row to `Ready`.
