---
title: "Images mal écrites"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
backgrounds:
  default: 3
---

# Images mal écrites

## Une image sans adresse

::Image{alt="Image sans adresse"}
La légende de l'image sans adresse.
::

## Une image dont l'adresse est un nombre

::Image{:src="3" alt="Image numérotée" :preview="true"}
La légende de l'image numérotée.
::

## Une citation dont le portrait est un booléen

::Quote{author="Antoine de Saint-Exupéry" :avatar="true"}
On ne voit bien qu'avec le cœur.
::

## La diapositive suivante

Le texte de la diapositive suivante.
