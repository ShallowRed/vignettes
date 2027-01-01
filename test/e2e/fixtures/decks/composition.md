---
title: "Composition"
status: public
theme: dsfr
lang: fr
syntax:
  split: heading
---

# Simplifier la demande d’aide au logement

Bilan de l’expérimentation

## Texte et liste

#### En ligne

La demande prend neuf minutes.

- Connexion par FranceConnect
- Reprise des revenus déclarés

1. Déposer
2. Vérifier

## Tableau

| Étape | Avant |
| --- | ---: |
| Dépôt | 12 jours |
| Décision | 14 jours |

## Graphique

::Chart
---
alt: Demandes par direction
title: Demandes reçues
subtitle: en nombre de dossiers
caption: "Source : direction du numérique"
marks:
  - { mark: barX, x: demandes, y: direction }
---
```csv
direction,demandes
Nord,12400
Rhône,8150
```
::

## Diagramme

:::Diagram{cols="3" rows="2"}
::Node{id="usager" title="Usager" at="1,1"}
::
::Node{id="instruction" title="Instruction" caption="Une étape par agent" at="2,1"}
::
::Node{id="decision" title="Décision" at="3,1"}
::
::Node{id="caisse" title="Caisse d’allocations" at="2,2"}
::
::Edge{from="usager" to="instruction" label="dépose sa demande"}
::
::Edge{from="instruction" to="decision" label="transmet"}
::
::Edge{from="instruction" to="caisse" label="vérifie"}
::
:::

## Image

::Image{src="/images/placeholder.svg" height="300px"}
Écran de confirmation
::

## Libellés longs

:::Diagram{cols="4"}
::Node{id="usager" title="Usager" at="1,1"}
::
::Node{id="administration" title="Administration" at="2,1"}
::
::Node{id="instructeurs" title="Instructeurs" at="3,1"}
::
::Node{id="commission" title="Commission" at="4,1"}
::
::Edge{from="usager" to="administration" label="dépose une demande de logement"}
::
::Edge{from="administration" to="instructeurs" label="transmet le dossier"}
::
::Edge{from="instructeurs" to="commission" label="propose"}
::
:::

## Libellés sur deux rangées

:::Diagram{cols="3"}
::Node{id="usager" title="Usager" at="1,1"}
::
::Node{id="service" title="Service" at="2,1"}
::
::Node{id="agent" title="Agent" at="3,1"}
::
::Node{id="commission" title="Commission" at="1,2"}
::
::Node{id="archives" title="Archives" at="2,2"}
::
::Node{id="bailleur" title="Bailleur" at="3,2"}
::
::Edge{from="usager" to="service" label="dépose sa demande de logement social"}
::
::Edge{from="service" to="agent" label="transmet"}
::
::Edge{from="service" to="archives" label="enregistre"}
::
::Edge{from="agent" to="bailleur" label="consulte"}
::
::Edge{from="commission" to="archives" label="conserve les pièces du dossier pendant cinq ans après la décision"}
::
::Edge{from="archives" to="bailleur" label="informe"}
::
:::

## Libellés à la largeur de l’espace

:::Diagram{cols="3"}
::Node{id="usager" title="Usager" picto="digital/avatar" at="1,1"}
::
::Node{id="service" title="Service" picto="digital/application" at="2,1"}
::
::Node{id="agent" title="Agent" picto="digital/avatar" at="2,2"}
::
::Node{id="bailleur" title="Bailleur" picto="buildings/house" at="3,2"}
::
::Edge{from="usager" to="service" label="certification"}
::
::Edge{from="service" to="agent" label="demande une pièce au bailleur"}
::
::Edge{from="agent" to="bailleur" label="certification"}
::
:::

## Cartes de hauteurs inégales

:::Diagram{cols="3" size="sm" gap="1.2em 4em"}
::Node{id="profil" title="Profil type" picto="digital/avatar" at="1,2"}
Une situation décrite
::
::Node{id="attendu" title="Résultat attendu" picto="digital/application" at="2,2"}
Le cas de test
::
::Node{id="developpeur" title="Développeur" picto="digital/avatar" at="3,1"}
::
::Node{id="juriste" title="Juriste" picto="digital/avatar" at="3,2"}
::
::Edge{from="profil" to="attendu"}
::
::Edge{from="attendu" to="developpeur" label="lisible par"}
::
::Edge{from="attendu" to="juriste"}
::
:::

## Six cartes

:::Diagram{cols="6"}
::Node{id="usager" title="Usager" at="1,1"}
::
::Node{id="administration" title="Administration" at="2,1"}
::
::Node{id="instructeurs" title="Instructeurs" at="3,1"}
::
::Node{id="commission" title="Commission" at="4,1"}
::
::Node{id="notification" title="Notification" at="5,1"}
::
::Node{id="versement" title="Versement" at="6,1"}
::
::Edge{from="usager" to="administration" label="authentification"}
::
::Edge{from="administration" to="instructeurs" label="transmet"}
::
::Edge{from="instructeurs" to="commission" label="propose une décision"}
::
::Edge{from="commission" to="notification" label="décide"}
::
::Edge{from="notification" to="versement" label="déclenche"}
::
:::

## Rangement automatique

:::Diagram{layout="auto" direction="TB"}
::Node{id="usager" title="Usager"}
::
::Node{id="instructeurs" title="Instructeurs"}
::
::Node{id="commission" title="Commission"}
::
::Node{id="archives" title="Archives"}
::
::Edge{from="usager" to="instructeurs" label="dépose"}
::
::Edge{from="instructeurs" to="commission" label="propose"}
::
::Edge{from="instructeurs" to="archives" label="conserve les pièces"}
::
:::

## Aller et retour

:::Diagram{layout="auto" route="orthogonal"}
::Node{id="usager" title="Usager"}
::
::Node{id="service" title="Service"}
::
::Edge{from="usager" to="service" label="dépose"}
::
::Edge{from="service" to="usager" label="répond"}
::
:::

## Rangement à angles droits

:::Diagram{layout="auto" direction="TB" route="orthogonal"}
::Node{id="usager" title="Usager"}
::
::Node{id="instructeurs" title="Instructeurs"}
::
::Node{id="commission" title="Commission"}
::
::Node{id="archives" title="Archives"}
::
::Edge{from="usager" to="instructeurs" label="dépose"}
::
::Edge{from="instructeurs" to="commission" label="propose une décision"}
::
::Edge{from="instructeurs" to="archives" label="conserve les pièces"}
::
:::

## Colonnes

::Columns
::Column
#### Au guichet

L’agent remplit le formulaire.
::
::Column
#### Au téléphone

L’agent rappelle dans la journée.
::
::

## Citation

::Quote{author="Nadia Benali" role="Agente d’accueil"}
Je passe plus de temps à expliquer la décision.
::

::Highlight{size="md"}
Aucune pièce n’est demandée deux fois.
::

## Code

```json
{ "eligible": true }
```

## Étapes à pictogramme

:::Scheme{:fragments="false"}
::Step{n="1" picto="digital/coding" title="Déposer"}
Douze questions
::
::Step{n="2" picto="digital/application" title="Décider"}
Une réponse
::
:::

## Étapes à icône

:::Scheme{:fragments="false"}
::Step{n="1" icon="ri:user-line" title="Déposer"}
Douze questions
::
::Step{n="2" icon="ri:server-line" title="Décider"}
Une réponse
::
:::

## Étapes sans signe

:::Scheme{:fragments="false"}
::Step{n="1" title="Déposer"}
Douze questions
::
::Step{n="2" title="Décider"}
Une réponse
::
:::

## Séquence

:::Sequence{:fragments="false"}
::Actor{id="a" icon="ri:user-line" title="Usager"}
::
::Actor{id="b" icon="ri:server-line" title="Service"}
::
::Message{time="10 h 00" from="a" to="b" label="Dépose"}
::
::State{label="État" values="a=Brouillon|b=Reçue"}
::
::Remark{over="a,b"}
La réponse arrive dans la journée.
::
:::

## Visite d’un fichier

:::JsonTour{file="demande.json" size="sm"}
::Zone{lines="2" picto="digital/coding" title="Identité"}
Un numéro.
::

```json
{
  "demande": "2026-004812"
}
```

:::

## Capture à côté du texte

:layout{media="right" size="2/3" src="/images/placeholder.svg" type="image" fit="contain"}

Le texte occupe le tiers de gauche.

- Un premier point

## Titre compact

:layout{heading="compact"}

Le titre laisse sa place au contenu.

## Cartes sur une photo

:layout{media="behind" src="/images/placeholder-dark.svg" alt="Image de démonstration" veil="60%"}

Une réponse porte le `motif`.

:::Diagram{cols="3" rows="1" legend="solid=Transmission|planned=Prévu en 2027"}
::Node{id="guichet" title="Au guichet" at="1,1" variant="plain"}
::
::Node{id="depot" title="Dépôt" at="2,1" n="1" emphasis}
Douze questions
::
::Node{id="decision" title="Décision" at="3,1" planned}
Motivée et signée
::
::Edge{from="depot" to="decision"}
::
:::

## Séquence sur une photo

:layout{media="behind" src="/images/placeholder-dark.svg" alt="Image de démonstration" veil="60%"}

:::Sequence{:fragments="false"}
::Actor{id="a" icon="ri:user-line" title="Usager"}
::
::Actor{id="b" icon="ri:server-line" title="Service"}
::
::Message{from="a" to="b" label="Dépose"}
::
::State{label="État" values="a=Brouillon|b=Reçue"}
::
::Remark{over="a,b"}
La réponse arrive dans la journée.
::
::Remark{over="a,b" color="#2e7d32"}
La demande est acceptée.
::
:::
