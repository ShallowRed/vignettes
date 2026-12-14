---
status: proposed
date: 2026-12-14
decision-makers: Lucas Poulain
---

# 0032 A theme names the icon collections that the common components draw in its decks

## Context and problem

Which icons does a common component draw in a deck? A theme follows the graphic charter of an organisation, and a charter chooses its icons: the DSFR draws those of Remix. `:i`, `::Step` and `::Area` take an Iconify name, a prefix that names a collection and the name of an icon in it.

## Considered options

- Remix for a theme whose lineage names no collection. Set aside by Lucas on 2026-12-14, who chose that such a theme draws no icon.
- An error for an icon outside the collections of the theme. Set aside by Lucas on 2026-12-14, who chose a warning: as [0020](0020-tolerant-reading-strict-publication.md) decides for a warning, the deck stays publishable.
- The announced period of [0019](0019-graded-deprecation-of-earlier-forms.md) for the icons that stop being drawn. Set aside by Lucas on 2026-12-14, after a count of the published versions and drafts of the production instance and of the published versions of the csplab instance: once `govtech4all` names Remix and Fluent and `produire-bio` names Remix, no deck counted loses an icon.

## Decision

This decision amends [0021](0021-common-components-and-three-kinds-of-extension.md): a theme, one of the three kinds of extension, names the icon collections that the common components draw in its decks. The `icons` field of a theme manifest lists Iconify prefixes among the collections of the decks, `BUNDLED_ICON_COLLECTIONS` of `packages/nuxt/src/build/theme-registry.ts`, which the studio bundles beside the icons of its own interface. A theme without `icons` takes the collections of the first theme of its lineage that declares some, and a theme that declares `icons` replaces those of its ancestor. `dsfr` and `minimal` name Remix.

A common component draws no icon outside the collections of the theme of its deck, and `checkDeck` reports that icon with the `icon-outside-theme` warning, which lets the deck be published ([0020](0020-tolerant-reading-strict-publication.md)). A theme whose lineage names no collection draws no icon. A deck whose theme the instance does not know draws every icon of `BUNDLED_ICON_COLLECTIONS`. On the studio and in its frozen bundles, an icon outside the bundled collections draws nothing: `icon.fallbackToApi` is `false`, and no page calls the public Iconify API. An icon that leaves the collections of its theme stops being drawn at once.

## Consequences

- A deck renders the same icons on every instance that knows its theme; a deck of common components renders in full on an instance whose theme names the collections it cites.
- An organisation theme that cites icons names its collections in its manifest, and is published again from a checkout that knows the `icons` field.
- The insertion snippets of the components write Remix icons: in a deck whose theme does not name Remix, an inserted `::Sequence` carries warnings that the author settles by removing or replacing the icons.
- The editor offers the Remix icons to a deck whose theme names Remix or is unknown to the instance, and the pictograms of the DSFR to a deck whose lineage holds `dsfr`.

## Confirmation

- `test/unit/theme-icons.test.ts` checks, in error in the CI, the inheritance of `icons`, the icon names a theme accepts, the list of `BUNDLED_ICON_COLLECTIONS` a manifest may name, and `icon.fallbackToApi` in `nuxt.config.ts`.
- `scripts/build-theme-tokens.ts`, run by `pnpm dev` and `pnpm build`, and `scripts/theme-push.ts` stop in error on an application theme or a published theme whose `icons` names another collection.
- `test/unit/check-deck.test.ts` checks the `icon-outside-theme` warning, and `test/e2e/deck.e2e.ts` that the components draw only the icons of the theme and request nothing from the public Iconify API, both in error in the CI.
