---
title: "Schéma par étapes"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
---

# Schéma par étapes

### De l'idée à la publication

::Mermaid{steps="A|B|mise_en_ligne|ligne"}
```mermaid
flowchart LR
  mise_en_ligne@{ img: "/images/placeholder.svg", label: "Publier", w: 60, h: 60, constraint: "on" }
  idee[Trouver une idée] --> A[Rédiger]
  A -->|une relecture| B[Corriger]
  B --> mise_en_ligne --> ligne[Mesurer]
```
::
