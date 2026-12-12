# Architecture and doctrine

Angle: the place of each change in the repository, the single sources of truth, the decisions and the texts. The behaviour case by case, the tests and the rendering on screen belong to the three other grids.

Read: [AGENTS.md](../../AGENTS.md), `eslint.config.js`, [architecture.md](../architecture.md), [docs/decisions](../decisions/README.md) with [0000](../decisions/0000-recording-decisions.md) and each decision the branch touches, the sections "Conventions" and "Pull requests" of [CONTRIBUTING.md](../../CONTRIBUTING.md).

Questions:

- Is each behaviour coded in the module that [AGENTS.md](../../AGENTS.md) and [architecture.md](../architecture.md) give it? Is a rule (a path, a limit, a name, a pattern) computed in one place?
- Does the branch copy a component, a composable, a port, a route or a helper that already exists?
- Does the branch apply, change or contradict a decision of the register? Does a lasting rule that the branch brings have its decision, written as [0000](../decisions/0000-recording-decisions.md) says?
- Does the prose of the documentation still describe the behaviour after the branch: the READMEs of the packages, `docs/`, `site/content/en` and `site/content/fr`? The tests check the generated references and the deck examples; the prose is left to the reviewer.
- Do the texts of the branch (commits, comments, documentation, decisions, locales) follow the section "Conventions" of [CONTRIBUTING.md](../../CONTRIBUTING.md) and the writing rules given in the instructions of the review?
- Does each dependency, option, indirection or file the branch adds answer a need that was expressed?

A finding quotes the rule and its source word for word, gives the `file:line` that departs from it and the correction it proposes.

## Counter-examples
