---
title: "Graphiques"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
---

# Graphiques

## Barres

::Chart
---
alt: Agents par direction
marks:
  - { mark: barX, x: agents, y: direction }
  - { mark: text, x: agents, y: direction, text: agents, textAnchor: start, dx: 6 }
---
```csv
direction,agents,budget
Affaires juridiques et commande publique,78,610750
Communication institutionnelle,42,450000
Direction générale des services,124,1240000
Ressources humaines,380,890500
Systèmes d’information,96,2310000
Éducation et petite enfance,1240,12400000
```
::

## Colonnes

::Chart
---
alt: Agents par direction
marks:
  - { mark: barY, x: direction, y: agents }
  - { mark: text, x: direction, y: agents, text: agents, dy: -14 }
---
```csv
direction,agents,budget
Affaires juridiques et commande publique,78,610750
Communication institutionnelle,42,450000
Direction générale des services,124,1240000
Ressources humaines,380,890500
Systèmes d’information,96,2310000
Éducation et petite enfance,1240,12400000
```
::

## Groupes

::Chart
---
alt: Demandes par année et par canal
x: { axis: null }
color: { legend: true }
marks:
  - { mark: barY, fx: année, x: canal, y: demandes, fill: canal }
  - { mark: text, fx: année, x: canal, y: demandes, text: demandes, dy: -14 }
---
```csv
année,canal,demandes
2023,Démarche en ligne,540
2023,Guichet de la mairie,1210
2023,Rendez-vous téléphonique,380
2024,Démarche en ligne,1120
2024,Guichet de la mairie,960
2024,Rendez-vous téléphonique,410
```
::

## Panneaux

::Chart
---
alt: Agents et budget par direction
marks:
  - { mark: barX, x: $panel, y: direction }
  - { mark: text, x: $panel, y: direction, text: $panel, textAnchor: start, dx: 6 }
panels:
  - { field: agents, title: Agents }
  - { field: budget, title: Budget, subtitle: en euros }
---
```csv
direction,agents,budget
Affaires juridiques et commande publique,78,610750
Communication institutionnelle,42,450000
Direction générale des services,124,1240000
Ressources humaines,380,890500
Systèmes d’information,96,2310000
Éducation et petite enfance,1240,12400000
```
::

## Panneaux de colonnes

::Chart
---
alt: Demandes et réponses par semaine
marks:
  - { mark: barY, x: semaine, y: $panel }
  - { mark: text, x: semaine, y: $panel, text: $panel, dy: -14 }
panels:
  - { field: demandes, title: Demandes }
  - { field: réponses, title: Réponses }
---
```csv
semaine,demandes,réponses
S1,12100,113
S2,12400,119
S3,13200,125
S4,12900,122
S5,13100,128
S6,12700,126
```
::

## Hauteur

::Chart
---
alt: Demandes et réponses par canal
caption: Demandes reçues en 2025
height: 200
x: { axis: null }
marks:
  - { mark: barX, x: $panel, y: canal }
panels:
  - { field: demandes }
  - { field: réponses, title: Réponses }
---
```csv
canal,demandes,réponses
En ligne,2480,2310
Guichet,1850,1850
Téléphone,920,870
```
::

## Commentaires

::Chart
---
alt: Demandes par canal, avec un commentaire
caption: Demandes reçues en 2025
height: 120
marks:
  - { mark: barX, x: demandes, y: canal }
  - { mark: ruleX, x: 0 }
  - { mark: text, x: demandes, y: canal, text: commentaire, textAnchor: start, dx: 6 }
---
```csv
canal,demandes,commentaire
En ligne,2480,Une demande sur deux arrive en dehors des heures d’ouverture de la mairie et de ses annexes et surtout le soir et le dimanche
Guichet,1850,Le guichet reçoit surtout les demandes qui réunissent plusieurs pièces à photocopier
Téléphone,920,Les appels servent à prendre rendez-vous
```
::

## Années

::Chart
---
alt: Demandes par année, de la plus récente à la plus ancienne
marks:
  - { mark: barY, x: année, y: demandes, sort: { x: null } }
  - { mark: text, x: année, y: demandes, text: demandes, dy: -14 }
---
```csv
année,demandes
2024,2480
2023,2340
2022,2100
```
::

## Lignes groupées

::Chart
---
alt: Demandes par direction et par année
marks:
  - { mark: barX, x: demandes, y: année, fy: direction }
---
```csv
direction,année,demandes
Accueil des usagers,2025,540
Accueil des usagers,2026,1210
Commission,2025,380
Commission,2026,1120
```
::
