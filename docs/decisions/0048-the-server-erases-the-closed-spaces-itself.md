---
status: proposed
date: 2026-12-29
decision-makers: Lucas Poulain
---

# 0048 The server erases the closed spaces itself

## Context and problem

What starts the erasure of the spaces and accounts that people closed more than `CLOSING_DAYS` ago? It needs the database, the bucket of the spaces and their secrets. The Docker image holds the built server alone, without the scripts of the repository.

## Considered options

- A cron job of the host that starts a script. Set aside because each host would have its own schedule to install, and the script would need a second build and a second copy of the secrets.
- A cron job that calls a route of the server. Set aside because a route that erases would be open to the network, behind one more secret to keep.

## Decision

A [scheduled task of Nitro](https://v2.nitro.build/guide/tasks), `spaces:purge`, runs in the process of the server ([0004](0004-one-process-per-instance.md)), twice a day. It erases nothing until the operator sets `NUXT_SPACE_PURGE`, which is also the number of spaces and accounts that one run may erase. The same run deletes the images that no deck of an open space cites, `MEDIA_KEPT_DAYS` after the last one was deleted, up to 1,000 for each space. A run without a failure sends a signal to a monitor (`NUXT_PURGE_HEARTBEAT_URL`). We revise this decision if Nitro removes its tasks, which its documentation calls experimental, or if an instance runs several processes.

## Consequences

- Every host runs the erasure without a schedule of its own.
- A server that is down at the hour of a run skips it: the next run takes over what is left.
- During a deployment two containers can run the task together. The erasures lock the rows, and the second one finds nothing left to do. An image is marked before its file is deleted, and the mark keeps the other container and a new upload away for an hour.
- An operator learns of a failure by the silence of the monitor, and reads its cause in the log.

## Confirmation

- `test/unit/space-purge.test.ts` checks the conditions, the limit, the signal and what an erasure leaves in every table, in error in the CI.
- No automatic check starts the task at its hour: we read its lines in the log of the staging instance after an update of Nitro.
