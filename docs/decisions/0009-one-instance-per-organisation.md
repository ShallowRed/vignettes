---
status: proposed
date: 2026-12-26
decision-makers: Lucas Poulain
---

# 0009 Each organisation has its own instance

## Context and problem

How does Vignettes serve several organisations, each with its decks, its themes and its people? The application of an organisation extends the studio layer and adds its themes and its components in code, such as its brand component (Directory Structure in [architecture.md](../architecture.md)). The data of one organisation must stay out of reach of the people of another.

## Considered options

- One instance that serves several organisations, each a tenant of the same database. Set aside for three reasons: an instance of its own keeps the data of an organisation apart from the others, we deploy, update and back up each instance on its own, and each organisation builds its application with its own themes and components in code.

## Decision

One instance serves one organisation. [0039](0039-an-instance-serves-several-spaces-from-one-database.md) amends this decision: an instance serves one or more spaces, whose rows carry the space they belong to, and an instance created for one organisation holds one space. An instance has its own database, which holds its decks, its accounts, its grants and its folders, and its own bucket, which holds its uploaded media, its published themes and its frozen bundles. Its variables give its name (`NUXT_PUBLIC_INSTANCE_NAME`), the handles of its owners and editors (`NUXT_OWNER_LOGINS`, `NUXT_EDITOR_LOGINS`), its OAuth apps and its domains. Only the instances of one organisation, such as its production and its staging, share a bucket; an instance that shares a bucket with another one reads its themes under a prefix of its own, `NUXT_FROZEN_S3_THEMES_PREFIX`.

## Consequences

- No table has a column of organisation: an account, a deck or a grant belongs to the instance whose database holds it, and a person who works with two organisations has an account on each instance.
- The instances that share a bucket share their uploaded media and their frozen bundles, whose keys (`media/…`, `frozen/…`) carry no prefix of instance.
- Each organisation runs its own database, bucket, domains and OAuth apps, which [deploy-scalingo.md](../deploy-scalingo.md) creates for each instance.
- We publish a theme to each instance that uses it with `mise run theme:push`, and again after a change of `@vignettes/theme-kit` or `@vignettes/theme-dsfr`, which the server reports as a gap ([theme-system.md](../theme-system.md)).
- Another arrangement may replace this one or run beside it when a need calls for it.
- A deck moves to another instance as its Markdown file, which `mise run content:push` sends; an image it cites by path or that the editor uploaded keeps working there ([presentation-format.md](../presentation-format.md)).

## Confirmation

- No automatic check reads the instances: the guide of each platform creates the database and the bucket of an instance, and the reviewer checks by hand that a change adds no data shared between organisations to one instance.
