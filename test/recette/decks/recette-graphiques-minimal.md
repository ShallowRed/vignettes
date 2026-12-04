---
title: Graphiques, essai minimal
lang: fr
theme: minimal
status: public
syntax:
  split: heading
---

# Graphiques

## Un graphique seul

::Chart
---
alt: "Couplages par approche : 19, 26, 24, 23, 32, 31, 36."
title: Couplages
subtitle: endroits du code qui changent ensemble
caption: "Source : relevé des couplages du 3 décembre 2026."
marginLeft: 260
x: { label: null, grid: true }
y: { label: null }
marks:
  - { mark: barX, x: couplages, y: approche }
  - { mark: text, x: couplages, y: approche, text: couplages, textAnchor: start, dx: 8 }
---
```csv
approche,couplages
1 · HTMX et petits scripts,19
2 · HTMX et Alpine.js,26
3 · Îlots Vue,24
4 · Éléments personnalisés,23
5 · Astro sur Node,32
6 · Profil en session,31
7 · Profil dans le navigateur,36
```
::

## Mesures de chargement
:subtitle{text="Lighthouse 13.6, profil mobile, 3 décembre 2026"}

::Chart
---
alt: "Trois graphiques en barres, approches 1 à 7. Scripts transférés en ko : 54, 78, 115, 116, 305, 54, 119. Affichage du plus grand élément en secondes : 4,1 ; 4,4 ; 4,5 ; 4,6 ; 10,1 ; 4,4 ; 4,6. Score de performance : 85, 81, 82, 81, 58, 82, 74."
marginLeft: 260
x: { label: null }
y: { label: null }
marks:
  - { mark: barX, x: $panel, y: approche }
  - { mark: text, x: $panel, y: approche, text: $panel, textAnchor: start, dx: 8 }
panels:
  - { field: scripts, title: Scripts transférés, subtitle: en ko }
  - { field: lcp, title: Affichage du plus grand élément, subtitle: LCP en secondes }
  - { field: score, title: Score de performance, subtitle: sur 100 }
---
```csv
approche,scripts,lcp,score
1 · HTMX et petits scripts,54,"4,1",85
2 · HTMX et Alpine.js,78,"4,4",81
3 · Îlots Vue,115,"4,5",82
4 · Éléments personnalisés,116,"4,6",81
5 · Astro sur Node,305,"10,1",58
6 · Profil en session,54,"4,4",82
7 · Profil dans le navigateur,119,"4,6",74
```
::

## Des catégories en couleur

::Chart
---
alt: "Nuage de points : poids des scripts et score de performance de sept approches, par famille."
color: { legend: true }
x: { label: Scripts (ko), grid: true }
y: { label: Score }
marks:
  - { mark: dot, x: scripts, y: score, fill: famille, r: 8 }
---
```csv
approche,famille,scripts,score
HTMX,Serveur,54,85
Alpine.js,Serveur,78,81
Îlots Vue,Îlots,115,82
Éléments personnalisés,Îlots,116,81
Astro,Application,305,58
Profil en session,Serveur,54,82
Profil dans le navigateur,Îlots,119,74
```
::

## Une description à corriger

::Chart
---
alt: Essai
marks:
  - { mark: barX, x: poids, y: approche }
---
```csv
approche,scripts
HTMX,54
```
::
