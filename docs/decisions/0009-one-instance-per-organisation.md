---
status: proposed
date: 2026-11-27
decision-makers: Lucas Poulain
---

# 0009 Each organisation has its own instance

## Context and problem

How does Vignettes serve several organisations, each with its decks, its themes and its people? The application of an organisation extends the studio layer and adds its themes and its components in code, such as its brand component (Directory Structure in [architecture.md](../architecture.md)). The data of one organisation must stay out of reach of the people of another.

## Considered options

- One instance that serves several organisations, each a tenant of the same database. Set aside because the studio is a Nuxt layer that the application of each organisation extends with its own components, which gives each organisation its components without tenants at run time.

## Decision

One instance serves one organisation. An instance has its own database, which holds its decks, its accounts, its grants and its folders, and its own bucket, which holds its uploaded media, its published themes and its frozen bundles. Its variables give its name (`NUXT_PUBLIC_INSTANCE_NAME`), the handles of its owners and editors (`NUXT_OWNER_LOGINS`, `NUXT_EDITOR_LOGINS`), its OAuth apps and its domains. An instance that shares a bucket with another one reads its themes under a prefix of its own, `NUXT_FROZEN_S3_THEMES_PREFIX`.

## Consequences

- No table has a column of organisation: an account, a deck or a grant belongs to the instance whose database holds it, and a person who works with two organisations has an account on each instance.
- Each organisation runs its own database, bucket, domains and OAuth apps, which [deploy-scalingo.md](../deploy-scalingo.md) creates for each instance.
- We publish a theme to each instance that uses it with `mise run theme:push`, and again after a change of `@vignettes/theme-kit` or `@vignettes/theme-dsfr`, which the server reports as a gap ([theme-system.md](../theme-system.md)).
- A deck moves to another instance as its Markdown file, which `mise run content:push` sends; an image it cites by path or that the editor uploaded keeps working there ([presentation-format.md](../presentation-format.md)).

## Confirmation

- No automatic check reads the instances: the guide of each platform creates the database and the bucket of an instance, and the reviewer checks by hand that a change adds no data shared between organisations to one instance.

## Open questions

- Two instances that share a bucket share their uploaded media and their frozen bundles, whose keys (`media/…`, `frozen/…`) carry no prefix of instance. We have not decided whether an instance may share a bucket with another organisation's instance, or whether every key takes the prefix.
