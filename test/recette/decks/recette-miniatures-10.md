---
title: "Recette · Miniatures sur 10 diapositives"
status: private
theme: dsfr
---

# Miniatures sur 10 diapositives

:subtitle{text="Présentation d'essai des miniatures du plan"}

---

## Ce que l'on observe

- Les équipes publient chaque semaine
- Les usagers trouvent la page en deux clics
- Le délai moyen baisse de 12 %
- Trois services partagent la même base

---

## Un texte et une image

:layout{media="right" src="/images/placeholder.svg"}

L'image occupe la moitié droite de la diapositive, le texte la moitié gauche.

---

## Les chiffres du trimestre

::Chart
---
alt: "Demandes traitées par mois : janvier 120, février 150, mars 180, avril 210."
marginLeft: 80
marks:
  - { mark: barX, x: demandes, y: mois }
---
```csv
mois,demandes
janvier,120
février,150
mars,180
avril,210
```
::

---

## Deux colonnes

:::Columns
::Column
À gauche, ce que l'équipe a livré pendant le trimestre.
::

::Column
À droite, ce qui reste à faire avant l'été.
::
:::

---

## Une image en fond

:layout{media="behind" src="/images/placeholder-dark.svg"}

Le texte passe devant l'image.

---

## Une citation

::Quote{author="Une usagère"}
J'ai trouvé la démarche du premier coup.
::

---

## Révéler point par point

::Fragments
- Premier point
- Deuxième point
- Troisième point
::

---

## Une pile verticale

La première diapositive de la pile.

----

### La suite de la pile

La deuxième diapositive, sous la première.

---

## Et ensuite

Les prochaines étapes de la partie 1, en une phrase.
