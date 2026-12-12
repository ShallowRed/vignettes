# Tests

Angle: what the tests of the branch prove and what they let through. The behaviour itself, the place of the code and the rendering on screen belong to the three other grids.

Read: the sections "Checks" and "Local acceptance" of [CONTRIBUTING.md](../../CONTRIBUTING.md), `vitest.config.ts`, `playwright.config.ts`, the helpers and data of `test/unit` and `test/e2e` that the tests of the branch use or could use.

Questions:

- For each behaviour the branch adds or changes, which test fails when the change is removed? List the behaviours without such a test.
- Is the test at the right level: a rule of the domain (`packages/core`, `layers/studio/shared`) in a unit test, a path through a screen in an end-to-end test? Do two tests prove the same thing?
- Do the cases that the request or the decision names have their test: limits, trash, restore, the rights of each role?
- Is a test removed, skipped (`.skip`, `.only`, `fixme`) or weakened (a looser assertion, a longer delay) in the branch that changes the code it tests?
- Does an end-to-end test wait for the hydration before a gesture, and find its elements by role and accessible name or by exact text? A fixed wait in milliseconds is a defect.
- Do the data of the tests reuse the existing helpers?
- Does the title of the test state the expected behaviour?
- Does a recette file ask only visual judgments that no measure settles ("Local acceptance" of [CONTRIBUTING.md](../../CONTRIBUTING.md))?

A finding names the behaviour, the test that is missing or proves nothing, and sketches the test to write, with its file. When the reviewer can run it, the finding gives the command and its output.

## Counter-examples
