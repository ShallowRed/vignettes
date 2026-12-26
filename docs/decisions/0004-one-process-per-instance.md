---
status: accepted
date: 2026-12-26
decision-makers: Lucas Poulain
---

# 0004 An instance runs as one process

## Context and problem

How many processes serve one instance? The collaborative rooms of Hocuspocus keep their open documents in the memory of the process, as do the rate limiter of passwords and tokens, the editors of a deck since its last snapshot, the deck tickets already redeemed, and the reading queue ([0036](0036-the-server-reads-the-decks-in-a-thread.md)), which keeps the slides and the outlines of the decks it read and which each replica would read again.

## Considered options

- Several replicas behind the router, with these five pieces of state moved to a shared store, such as the Redis extension of Hocuspocus. Set aside because an instance serves a small team, and a shared store adds one more service to host and pay for on every platform, without a measured need. One process also keeps the deployment, the recovery and the debugging simple, and spares us keeping the replicas of a collaborative room consistent.

## Decision

An instance runs as one process, one web container on Scalingo (`sc scale web:1`). [0039](0039-an-instance-serves-several-spaces-from-one-database.md) amends this decision: the process serves every space of the instance, and the state of a space that it keeps in memory names its space. We revise this decision when the load of an instance exceeds what one container serves. Before we run several replicas, we write a new decision that moves the five pieces of state to a shared store.

## Consequences

- Two editors of a deck always reach the same document, and the rate limits count every attempt.
- The process bounds the throughput of the instance. On Scalingo, the router keeps a queue of 50 requests per web container and answers 503 to a request that arrives while it is full ([routing](https://doc.scalingo.com/platform/networking/public/routing)). [0024](0024-app-files-from-a-static-bucket.md) serves the app files from a static bucket on such an instance.
- During a deployment two containers run together for a short time, which the migrations handle with an advisory lock (see [0002](0002-storage-behind-ports.md)).

## Confirmation

- No automatic check counts the processes of an instance. The guide of each platform gives the command that sets one ([deploy-scalingo.md](../deploy-scalingo.md)), and [architecture.md](../architecture.md) lists the state kept in memory, which the reviewer checks when a change adds to it.
