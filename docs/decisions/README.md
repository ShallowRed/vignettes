# Decisions

The decisions that shape the code of Vignettes, one per file. [0000](0000-recording-decisions.md) says what goes in a decision and how we write it, and [docs/design](../design/README.md) holds the decisions of interface design.

- [0000](0000-recording-decisions.md) Recording a decision.
- [0001](0001-deck-format-in-the-core.md) We define the deck format once, in the core.
- [0002](0002-storage-behind-ports.md) The studio reaches its rows through ports, with PostgreSQL by default.
- [0003](0003-separate-deck-origin.md) We serve deck pages from an origin on another registrable domain.
- [0004](0004-one-process-per-instance.md) An instance runs as one process.
- [0005](0005-earlier-forms-stay-readable.md) Earlier forms of the format stay readable, without a version of the syntax.
- [0006](0006-adapter-keys-under-their-adapter.md) We write the keys of an adapter under the key of that adapter.
- [0007](0007-content-in-the-database.md) The content of an instance is in its database, and the image holds code only.
- [0008](0008-one-yjs-lineage-per-draft.md) A draft is a Yjs document with one lineage, which the server writes through one module.
- [0009](0009-one-instance-per-organisation.md) Each organisation has its own instance.
- [0010](0010-packages-and-lint-boundaries.md) The repository is split into packages and a studio layer, whose boundaries are lint rules.
- [0011](0011-markdown-text-is-the-source.md) The Markdown text of a deck is the one source of every editing mode.
- [0012](0012-powerpoint-export-in-the-browser.md) We export a deck as PowerPoint in the browser.
- [0013](0013-self-hosted-audience-and-error-tracking.md) We measure the audience with Umami and track errors with GlitchTip, hosted by the operator.
- [0014](0014-studio-events-without-person-identifier.md) The studio sends its events from the browser, from a closed catalog, without an identifier of the person.
- [0015](0015-private-bucket-served-by-the-application.md) The bucket is private, and the application serves its files.
- [0016](0016-role-read-from-the-database-at-each-request.md) The role of an account is read from the database at each request.
- [0017](0017-features-on-trial-per-environment.md) A feature on trial opens where the acceptance kit opens and on the instances that name it.
- [0018](0018-plugins-published-from-the-repository.md) The plugins for agents are published from this repository, with references written from their sources.
- [0019](0019-graded-deprecation-of-earlier-forms.md) We deprecate an earlier form for an announced period, with precautions graded by its reach.
- [0020](0020-tolerant-reading-strict-publication.md) The renderer shows every deck within its reading limits, and the studio refuses to publish a deck with an error.
- [0021](0021-common-components-and-three-kinds-of-extension.md) A set of common components holds on every instance, and we extend the language by theme, by composition and by component in code.
- [0022](0022-digest-of-a-publication-and-a-save.md) A publication and a save check the digest of the text they expect.
- [0023](0023-publication-by-an-account-without-a-global-role.md) A publication by an account without a global role sets no access from its text.
- [0024](0024-app-files-from-a-static-bucket.md) An instance whose router limits queued requests serves its app files from a static bucket.
- [0025](0025-published-bundle-files-under-a-secret-path.md) A published frozen bundle loads its files from the static bucket under a secret path.
- [0026](0026-extensions-add-media-schemes-a-key-and-checks.md) An extension package adds to the deck format its media schemes, its frontmatter key and its checks.
- [0027](0027-freezing-a-deck-in-two-gestures.md) A deck is frozen in two gestures, and the freeze and the unfreeze are the one way a request changes its frozen state.
- [0028](0028-extensions-check-the-content-of-their-blocks.md) An extension package checks the content of its blocks, and an error there refuses a publication.
- [0029](0029-subfolders-for-navigation.md) A folder holds subfolders for navigation, on two levels, and grants stay on the top-level folder.
- [0030](0030-every-public-deck-in-the-public-catalog.md) Every public deck is in the public catalog.
- [0031](0031-yaml-head-past-three-attributes.md) The editor writes a YAML head past three attributes.
- [0032](0032-a-token-files-a-deck-a-person-opens-its-access.md) A personal token files a deck in the catalog, and a person opens its access.
- [0033](0033-a-theme-names-its-icon-collections.md) A theme names the icon collections that the common components draw in its decks.
- [0034](0034-carry-a-deck-and-its-images-in-one-archive.md) A deck and its images travel in one archive.
- [0035](0035-the-editor-reaches-no-route-of-its-host.md) The editor of a deck is a layer that reaches no route of its host.
