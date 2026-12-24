---
title: "Écrans"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
---

# Écrans

## Écran à sa proportion

:layout{screen}

::StoryFrame{src="/images/placeholder.svg" type="image" ratio="1000/520" label="Un écran à sa proportion"}
::

## Galerie sur un écran

:layout{screen}

:::Screens{cols="2"}
::StoryFrame{src="/images/placeholder.svg" type="image" label="Premier écran"}
::
::StoryFrame{src="/images/placeholder.svg" type="image" label="Second écran"}
::
:::

## Liens sous un écran

:layout{screen}

:::Screens{cols="2"}
::StoryFrame{src="/images/placeholder.svg" type="image" label="Écran légendé" href="https://example.com/legende"}
::
::StoryFrame{src="/images/placeholder.svg" type="image" ratio="1/2" href="https://example.com/seul"}
::
:::
