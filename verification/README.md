# Verification

Scripts of the Quality Control role. What they check is stated in [`tenure.verification`](../aim/tenure/verification/tenure.verification.aim) Record QualityGate; the status per gate is in [`HANDOFF.md`](HANDOFF.md).

## Container smoke check: `smoke.sh`

```sh
verification/smoke.sh ghcr.io/nemicko/the-art-of-tenure@sha256:<digest> [expected-version]
```

Work package Q2 of `tenure.rotation_4`. The script resolves a tag to its digest and starts the image by digest with `--memory 192m --cap-drop ALL` on a random local port and its own named volume for `/data`. It removes the container and the volume on exit. The expected version is the image label `org.opencontainers.image.version` unless given. It needs bash, docker, curl and jq.

It prints `Passed <gate>` or `Failed <gate>` for each gate, with what it saw indented below. It exits 1 when a blocking gate failed and 2 on a usage or setup error.

| Gate | What the script does |
| --- | --- |
| `container-health` | Waits up to 30 s for Docker's health state `healthy`. This needs a `HEALTHCHECK` in the image (E2). It also waits for `/api/health` to answer `ok`. |
| `image-contract` | Checks port 8080 serves the start page, a non-root user, `/version.json` with version and revision, `/data` as the only volume and `DB_PATH` under it, and that `docker diff` shows no writes outside `/data`. It also confirms the 192 MiB limit, that all capabilities are dropped and that the container was not killed for memory. |
| `version-visible` | Checks the `/version.json` version equals the expected one and is the 12-character commit id, and that the revision matches the image label. Checks the game server's `TENURE_VERSION` equals it and that the client shows `/version.json` in `#app-version`. |
| `name-entry` | Registers an alias and gets a key (201). The same alias in other letter case is refused (409). Invalid aliases are refused (400). |
| `result-case` | A result with a wrong key is refused (403). Then it submits one loss and one win under the alias, the loss first, with fixed seeds `qc-smoke-loss` and `qc-smoke-win`. It finds both in `/api/leaderboard` with every field and the win before the loss. |
| `results-kept` | Recreates the container on the same volume and finds both results, the alias (409) and its key (resubmitting the win answers 200). |

The results go to the throwaway volume of the smoke container, never to the shared leaderboard. The container runs without `TENURE_TEST_MODE`, because in test mode the server stores no results (`tenure` TEST-MODE).
