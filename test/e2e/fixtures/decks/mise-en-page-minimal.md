---
title: "Mise en page minimale"
status: public
theme: minimal
code: nuit
lang: fr
syntax:
  split: heading
---

# Mise en page minimale

## Sans média

Un paragraphe court.

## Média à droite, texte court

:layout{media="right" src="/images/placeholder.svg"}

Un paragraphe court.

## Média à droite, texte trop long

:layout{media="right" size="3/4" src="/images/placeholder.svg"}

- Un point de la liste, écrit sur une ligne entière du texte, numéro 1
- Un point de la liste, écrit sur une ligne entière du texte, numéro 2
- Un point de la liste, écrit sur une ligne entière du texte, numéro 3
- Un point de la liste, écrit sur une ligne entière du texte, numéro 4
- Un point de la liste, écrit sur une ligne entière du texte, numéro 5
- Un point de la liste, écrit sur une ligne entière du texte, numéro 6
- Un point de la liste, écrit sur une ligne entière du texte, numéro 7
- Un point de la liste, écrit sur une ligne entière du texte, numéro 8
- Un point de la liste, écrit sur une ligne entière du texte, numéro 9
- Un point de la liste, écrit sur une ligne entière du texte, numéro 10
- Un point de la liste, écrit sur une ligne entière du texte, numéro 11
- Un point de la liste, écrit sur une ligne entière du texte, numéro 12
- Un point de la liste, écrit sur une ligne entière du texte, numéro 13
- Un point de la liste, écrit sur une ligne entière du texte, numéro 14

## Média en bas, texte qui l'atteint

:layout{media="bottom" size="3/4" src="/images/placeholder.svg"}

- Un point de la liste numéro 1
- Un point de la liste numéro 2
- Un point de la liste numéro 3
- Un point de la liste numéro 4

## Image derrière un voile

:layout{media="behind" src="/images/placeholder.svg" veil="50%"}

Un paragraphe court.

## Texte xs

:layout{text="xs"}

:subtitle{text="Un sous-titre"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Texte sm

:layout{text="sm"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Texte md

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Texte lg

:layout{text="lg"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Texte xl

:layout{text="xl"}

:subtitle{text="Un sous-titre"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Média à 2/3

:layout{media="right" size="2/3" src="/images/placeholder.svg"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Texte xs à côté d'un média à 3/4

:layout{media="right" size="3/4" src="/images/placeholder.svg" text="xs"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Marges réduites

:layout{inset="tight"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Texte xs à côté d'un média à 2/3

:layout{media="right" size="2/3" src="/images/placeholder.svg" text="xs"}

- Un point court, numéro 1
- Un point court, numéro 2
- Un point court, numéro 3

## Code sans coloration

```python
print("Bonjour")
```
