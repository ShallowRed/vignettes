---
title: Coudes arrondis des flèches
lang: fr
theme: minimal
status: private
syntax:
  split: heading
---

### Par les côtés

:::Diagram{layout="grid" cols="2" route="orthogonal" gap="2em 6em" :fragments="false"}
::Node{id="modele" at="1,1" icon="ri:node-tree" title="Modèle de contenus"}
::
::Node{id="backoffice" at="2,1" icon="ri:edit-box-line" title="Back office"}
::
::Node{id="design" at="1,2" icon="ri:palette-line" title="Design system"}
::
::Node{id="pages" at="2,2" icon="ri:layout-4-line" title="Pages"}
::
::Edge{from="modele" to="backoffice" :arrow="true"}
::
::Edge{from="modele" to="pages" :arrow="true"}
::
::Edge{from="design" to="pages" :arrow="true"}
::
:::

### Par le haut et le bas

:::Diagram{layout="grid" cols="3" route="orthogonal" gap="5em 2em" :fragments="false"}
::Node{id="source" at="2,1" icon="ri:database-2-line" title="Source"}
::
::Node{id="gauche" at="1,2" icon="ri:file-list-line" title="Articles"}
::
::Node{id="centre" at="2,2" icon="ri:compass-3-line" title="Guides"}
::
::Node{id="droite" at="3,2" icon="ri:chat-quote-line" title="Témoignages"}
::
::Edge{from="source" to="gauche" anchors="bottom,top" :arrow="true"}
::
::Edge{from="source" to="centre" anchors="bottom,top" :arrow="true"}
::
::Edge{from="source" to="droite" anchors="bottom,top" label="reprise" :arrow="true"}
::
:::

### Par un côté et le haut

:::Diagram{layout="grid" cols="3" route="orthogonal" gap="4em 4em" :fragments="false"}
::Node{id="depart" at="1,1" icon="ri:inbox-line" title="Demande"}
::
::Node{id="bas" at="2,2" icon="ri:check-line" title="Validation"}
::
::Node{id="fin" at="3,1" icon="ri:send-plane-line" title="Mise en ligne"}
::
::Edge{from="depart" to="bas" anchors="right,top" :arrow="true"}
::
::Edge{from="bas" to="fin" anchors="top,left" dashed :arrow="true"}
::
:::
