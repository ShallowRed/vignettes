# Correctness

Angle: the behaviour the branch delivers, case by case, against the request of the author and the decisions it applies. The place of the code, the tests and the rendering on screen belong to the three other grids.

Read: the request quoted in the instructions of the review, the linked issue, the decisions of [docs/decisions](../decisions/README.md) that the branch applies or changes, [access-matrix.md](../access-matrix.md), [api-routes.md](../api-routes.md), the data flow in [architecture.md](../architecture.md).

Questions:

- For each gesture and each request the branch adds or changes, what does it give for an empty value, a value at the limit and beyond, a missing resource, a resource in the trash, renamed or moved?
- After each action, which page, list or cache does the action make wrong? For example a page left open on a folder that the action renames or trashes.
- Does the studio still read a deck, a draft or a file written before the branch ([0005](../decisions/0005-earlier-forms-stay-readable.md))? Does a write of a draft go through `writeDraftText()` and keep its lineage ([0008](../decisions/0008-one-yjs-lineage-per-draft.md))?
- Who reads, edits, publishes and trashes after the change? Compare with [access-matrix.md](../access-matrix.md) and with the role read at each request ([0016](../decisions/0016-role-read-from-the-database-at-each-request.md)).
- Is an input that comes from a person, a file or the command line (a path, a slug, an object key such as `__proto__`, a size) checked before use?
- Does an operation that writes several rows write all of them or none?
- Do the client and the server, the studio and the command line, apply the same rule?

A finding gives a scenario that one can replay: the starting state, the gesture or the request, the result obtained, the result expected and the line at fault. A finding without a scenario is a question, to arbitrate.

## Counter-examples
