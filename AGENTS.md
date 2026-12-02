---
aim_version: 7.0
aim_root: ./aim/
spec: https://raw.githubusercontent.com/juicejs/agentic-intent-model/refs/heads/master/specification.md
---

# Working with AIM

Read the cached [AIM v7.0 specification](aim/specs/spec.md) and the [root intent](aim/tenure/tenure.aim). The declared URL is the source for the verbatim cache. The [project README](README.md) lists the Phase 1 group assignments.

The .aim files under aim/ define project behavior. Use the README and pull request notes for coordination, open questions and handoffs. Update the owning intent when a decision changes what the game or its delivery process must do. Define round work packages and their acceptance criteria in the relevant AIM project intent. Use the README to link to those intents.

In Phase 1, use AIM's Architect mode to propose definitions for your group's area. Write observable requirements with stable labels. Reuse shared terms and use fully qualified AIM addresses when linking existing nodes. Children are discovered from their paths and parent declarations. The graph is derived from the source files.

When realization starts, use the relevant AIM requirements to guide implementation and add bindings to actual artifacts where useful. In Reviewer mode, start with fresh context, read the intent and evidence, and report findings. The student group names describe areas of responsibility. The AIM mode describes the work the agent is doing.

## Game design rules

These hold for every agent and every group whenever work touches what a player sees, does or meets in a round: the client, the level generator, round state, results and verification cases.

- **Read first.** Read the [gameplay intent](aim/tenure/gameplay/tenure.gameplay.aim) before you change `client/`, `shared/` or the round and result parts of `server/`, and before you write a verification case. It is the authority for rules, values and look; `design/` holds the material it points to, explained in `design/README.md`.
- **Values as written.** Health, damage, speeds, timings, rooms, enemies, weapons and sabotages are the stated rows of the gameplay Records. Use them verbatim. A value that is missing is a question for Game Design in your handoff, never a placeholder you invent.
- **No unstated gameplay.** Build only behaviour an intent states. A rule you need that no intent states is proposed as a labelled requirement in the owning intent, not added to code on its own.
- **Rooms.** Rooms come from `design/rooms/rooms.json` in the order of Record RoomPlan. After any change to a map run `node design/rooms/check.js`; after any change to generated levels bump `GENERATOR_VERSION` in `shared/levelGenerator.js`.
- **Look.** Every screen follows `Style: ServerRoom` (in the root intent `tenure`), `View: GameScreen` and the requirements LOOK, ISO-VIEW, FLAT-VIEW, VIEW-SWITCH, WALL-CUTAWAY, ROOM-NAMES, HUD, SOUND-TOGGLE, CONTROLS-LEGEND and THREAT-RED. There are two views on one switch: the isometric view, the default (`client/src/isoRenderer.js`), and the flat 2D view; both draw the same round. The mockups in `design/mockups/` show the target screen; their numbers are illustrative. Where all of these leave a detail open, match the reference photo `docs/look/server-room-practice-range.jpg` (Knowledge LookReference) for colours, page layout and the flat view, and record your choice.
- **Reviewing.** In Reviewer mode, check a change against these requirements by label and report any behaviour no intent states as drift.

## Working across roles and branches

The groups rotate between the roles Game Design, Architect, Development, Quality Control and Deployment. All roles work **at the same time**, each with AI agents, and new pull requests are opened and merged many times a day, also from forks. Do not wait for another role's handoff: work in parallel on what your role owns and stay current with everyone else's work. These rules keep the work of all roles mergeable and the model consistent. An agent in Reviewer mode only reads: it fetches into a scratch clone or reads `origin/*` refs and never merges, commits or pushes (AIM §11).

1. **Update often.** Run `git fetch --all --prune` and look at open pull requests (`gh pr list`, including pull requests from forks: `git fetch origin pull/<n>/head:refs/remotes/pr/<n>`) at the start of every session, before every commit, before every push and pull request, and between tasks. When `origin/main` has moved, merge it into your branch at once (`git merge origin/main`), run the tests and fix conflicts while they are small. Read the handoff sections of the README and every `*/HANDOFF.md` again whenever they changed. For each open branch or pull request, read `git diff origin/main...<ref> -- aim/` before changing an intent it touches.
2. **Architecture first, improvements welcome.** The requirements of the root intent `tenure` decide where round state, results and data live, how Actors are controlled, how data is stored and how test mode works. Every role builds on them and does not work around them. A role that finds a better way proposes it in Architect mode: it changes the root intent in its own pull request, with the reason in the requirement's source, and names it in its handoff for the Architect; a smaller doubt is an open question for the Architect. The Architect role reviews such changes first and keeps the better solution.
3. **Build on the newest state.** Start a branch from `origin/main` and merge the open branches and pull requests your work depends on with `git merge --no-ff`. Never rebase or rewrite another role's branch. Keep pull requests small and open them early, as drafts if unfinished, so other roles see the work (after the human agreed, rule 9). The pull request names the branches it contains and the order in which the open pull requests should be merged. A merge conflict in another role's file is resolved by keeping both sides' intent where possible; name every such resolution in the pull request so that the owning role confirms it.
4. **Keep the impact set consistent.** When you change a node, walk its whole impact set (AIM §12): every node that reaches it through inbound edges, every `from [...]` source drawn from it, and every binding and reference in the README and the handoffs. Update what the change made wrong and state explicitly where an unchanged satisfier still holds (AIM §11). Do not rewrite mentions that are still true.
5. **Never resolve a conflict silently.** When your change contradicts the intent of another role, do not change their intent to fit. The one exception is a proposal to the root intent under rule 2, marked `proposed` in its source until the Architect confirms it. Ask the human you work with, or record it as an open question for that role in your handoff. A gap is a question, not an invention (AIM §1, §15).
6. **Roles, not groups.** Name the role in `owner:` and in handoffs (`"Development"`, not `"Group 4 — Development"`).
7. **Find your next work yourself.** Before building, run a Reviewer pass for your role: compare your intent with its realization and with the gates in `tenure.verification` Record QualityGate that name your role, read the open items for your role in the handoffs, and report drift. Then work on the items in that order.
8. **Hand off.** End your work with a handoff in the README section of your role or in the pull request: the changed AIM addresses, an example of the expected outcome, and the open decisions with the role that can make them.
9. **Ask the human first** before a push, opening or merging a pull request, a merge into `main`, deleting a branch or any force operation.
