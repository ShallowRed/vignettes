---
status: accepted
date: 2026-12-26
decision-makers: Lucas Poulain
---

# 0001 The header shows the title of the space

## Context and problem

How does a person know which space a page belongs to, and how do they go to another one? A person can be a member of several spaces ([0041](../decisions/0041-an-account-belongs-to-the-instance-and-joins-spaces.md)), and the studio opens the last one they used. A person who does not see the title of the space can create a deck in the wrong one.

## Decision

With the space addresses ([0042](../decisions/0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)), the header of the studio shows the title of the space of the page. On the home page of the space, it takes the place of the name of the studio; on the other pages, it takes the place of the home page at the start of the path. A page that belongs to no space, such as the access tokens, shows the last space of the account.

The title opens the list of the spaces of the account, with the role held in each, as soon as the account has another space to go to. On an instance where accounts create spaces, it opens the list for every signed-in account, and the list ends with the way to create one. A personal space shows its kind to its owner in place of the role. Choosing a space opens its home page. For a visitor, the title opens no list, nor for an account whose one space is the one on screen where accounts create none. To a person who is not a member of a space that does not publish, the header shows the name of the address in place of the title.

Below the `lg` width, the title is hidden outside the home page, and the mark of Vignettes leads to the home page of the space.

## Consequences

- On a computer, a person reads the title of the space on every page of the studio that has the header. Below the `lg` width, on a phone for instance, they go back to the home page to read it or to change space.
- In a space, the header shows the mark of Vignettes without its name.
- A page of the studio gives its path to the header with the home page as its first item, which the title of the space replaces (`AppTitle.vue`).

## Confirmation

- `test/e2e/spaces.e2e.ts` checks the title and the list for an account of two spaces, an account of one space and a visitor, the last space on the access tokens, a long title on a computer, and the width of the list on a phone, in error in the CI.
- The reviewer checks by hand that a new page of the studio gives its path to the header, and that below the `lg` width the title is hidden outside the home page and the mark leads there.
