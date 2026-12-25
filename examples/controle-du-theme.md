---
title: Contrôle du thème
theme: exemple-marque
syntax:
  split: heading
---

# Contrôle du thème

:subtitle{text="Chaque rôle de diapositive et chaque élément que colore un thème"}

## Une section

:quicklink{text="Pressé ? La documentation en une page" href="https://example.org"}

Une ligne avec [un lien](https://example.org) sur la surface de la section.

### Un contenu court

Une phrase sous le titre.

### Un contenu long

Un paragraphe avec un lien vers [la documentation](https://example.org), du texte **en gras** et du code en ligne : la commande `git diff --exit-code`, le chemin `docs/guides/getting-started.md` et la réponse `{"detail": "Resource not found."}`.

- Un élément de liste, assez long pour passer sur deux lignes quand la fenêtre est étroite.
- Un deuxième élément, avec `un segment de code`.
- Un troisième élément.

Un dernier paragraphe, en texte courant, pour remplir la hauteur de la diapositive et vérifier l'espace entre les blocs.

### Un tableau et une citation

| Étape | Délai |
|-------|-------|
| Dépôt | 1 jour |
| Instruction | 10 jours |

::Quote{author="Une usagère"}
La démarche tient sur une page.
::

### Un bloc de code

```ts
export function delai(jours: number): string {
  return `${jours} jours`
}
```

### Deux colonnes

:::Columns
::Column
La colonne de gauche, avec `du code en ligne`.
::

::Column
La colonne de droite.
::
:::

### Une image à droite

:layout{media="right" src="/images/placeholder.svg"}

Le texte occupe la moitié gauche de la diapositive.

### Une image large à gauche

:layout{media="left" size="2/3" src="/images/placeholder.svg" fit="contain"}

Le texte occupe le tiers droit de la diapositive.

### Une image sous le texte

:layout{media="bottom" src="/images/placeholder.svg"}

L'image prend la hauteur que le texte laisse.

### Une image derrière le texte, avec un cadre

:layout{media="behind" src="/images/placeholder.svg" alt="Image d'exemple"}

:quicklink{text="Pressé ? La documentation en une page" href="https://example.org"}

Le cadre prend la couleur de surface du thème.

### Une image derrière le texte, sous un voile

:layout{media="behind" src="/images/placeholder.svg" alt="Image d'exemple" veil="50%"}

:quicklink{text="Pressé ? La documentation en une page" href="https://example.org"}

Le texte est en couleur claire sur le voile.

### Un diagramme Mermaid

::Mermaid
```mermaid
flowchart LR
  depot[Dépôt] --> instruction[Instruction] --> reponse[Réponse]
```
::

### Un diagramme dessiné

:::Diagram{layout="grid" cols="3" rows="2"}
::Area{at="2,1" span="2,1" title="Le service" color="purple"}
::
::Node{id="depot" at="1,1" picto="document/contract" title="Dépôt" color="green"}
::
::Node{id="instruction" at="2,1" picto="digital/data-visualization" title="Instruction" :emphasis="true"}
Une étape par agent
::
::Node{id="reponse" at="3,1" picto="digital/application" title="Réponse" :planned="true"}
::
::Area{at="1,2" span="1,1" title="Envoi" tone="subject"}
::
::Node{id="pieces" at="1,2" title="Pièces" variant="flow"}
::
::Edge{from="depot" to="instruction" label="transmet"}
::
::Edge{from="instruction" to="reponse" :dashed="true"}
::
:::

## Un titre `##` avec du contenu

Cette diapositive a un titre `##`, un paragraphe et un diagramme : elle prend le fond d'une diapositive de contenu.

::Mermaid
```mermaid
flowchart LR
  depot[Dépôt] --> instruction[Instruction] --> reponse[Réponse]
```
::
