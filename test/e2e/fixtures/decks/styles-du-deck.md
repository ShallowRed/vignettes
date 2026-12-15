---
title: "Styles du deck"
status: public
lang: fr
syntax:
  split: heading
---

# Styles du deck

## Les éléments d'une diapositive

Un paragraphe avec un [lien](https://example.com) et du `code`.

- Un point
- Un autre point

1. Une étape
2. Une autre étape

![Image de substitution](/images/placeholder.svg)

| Colonne | Valeur |
| ------- | ------ |
| Une     | 1      |

```ts
const total: number = 1 // note
```

```yaml
total: 1 # note
```

## Une visite de fichier

:::JsonTour{file="bilan.md" mark="gras|italique" underline="example"}
::Zone{lines="1" title="Texte"}
Le texte du bilan.
::

```markdown
Un mot **gras**, un mot *italique* et un [lien](https://example.com).
Une autre ligne.
```

:::
