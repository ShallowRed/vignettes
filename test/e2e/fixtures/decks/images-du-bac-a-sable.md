---
title: "Images du bac à sable"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
brand:
  operator: /images/placeholder.svg
  operatorAlt: Logo de l'opérateur
---

# Images du bac à sable

## Une image Markdown

![Image de substitution](/images/placeholder.svg)

## Une image et son aperçu

::Image{src="/images/placeholder.svg" alt="Image de substitution" :preview="true"}
::

## Une citation

::Quote{author="Antoine de Saint-Exupéry" avatar="/images/placeholder.svg"}
On ne voit bien qu'avec le cœur.
::

## Un fichier et sa capture

:::JsonTour{file="deck.json" image="/images/placeholder.svg" alt="Capture du fichier"}
::Zone{lines="2" title="Titre"}
Le titre de la présentation.
::

```json
{
  "title": "Images"
}
```

:::

## Un écran en image

::StoryFrame{src="/images/placeholder.svg" type="image" title="Écran de démonstration" :lightbox="true"}
::

## Un média à côté du texte

:layout{media="right" src="/images/placeholder.svg" alt="Image de substitution" lightbox="true"}

Le texte à côté de l'image.

## Un média derrière le texte

:layout{media="behind" src="/images/placeholder-dark.svg" alt="Image de démonstration" veil="40%"}

Le texte sur l'image.

## Une image de fond

:slide-background{image="/images/placeholder.svg"}

Le texte sur l'image de fond.
