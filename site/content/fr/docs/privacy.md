---
title: Confidentialité
description: Ce que le site de Vignettes mesure et combien de temps il le conserve.
navigation: false
---

Ce site compte ses pages vues avec Umami, hébergé par Vignettes sur son propre serveur. Pour chaque page vue, Umami enregistre l'adresse de la page, l'origine du site d'où vient le visiteur, le navigateur, le système, la langue, le pays et la taille de l'écran.

Cette mesure ne dépose aucun cookie, sert seulement à connaître la fréquentation du site et ne suit personne d'un site à l'autre. Les données sont conservées 25 mois au plus.

Le site dépose un seul cookie, `i18n_redirected`, qui garde la langue du site que vous avez lue en dernier, pour que l'adresse `vignettes.io` s'ouvre dans cette langue. Il est conservé un an.

Dans le bac à sable, une présentation ouverte compte pour une page vue, sans son titre ni l'adresse de ses diapositives. Le site compte aussi ces gestes, quand ils ont abouti :

- insérer une diapositive, un composant ou une image, avec le modèle de la diapositive, le nom du composant ou l'origine de l'image (votre fichier ou l'image d'exemple), et la façon de l'insérer (barre d'outils, aide, dépôt ou collage) ; un composant qui vient d'une extension est envoyé sous le seul nom « extension » ;
- changer la disposition d'une diapositive dans le panneau « Mise en page », en disant si vous avez appliqué une proposition ;
- ouvrir l'aide, les icônes ou le plan ;
- télécharger la présentation ou ouvrir un fichier, avec le format, `.md` ou `.zip` ;
- exporter, avec le format, PDF ou PowerPoint ; l'export PDF est compté quand la vue à imprimer s'ouvre, même si vous n'enregistrez pas le fichier ensuite ;
- cliquer sur « Nous écrire ».

Avec chaque geste, Umami enregistre les mêmes informations qu'avec une page vue, sauf le site d'où vous venez. Aucun de ces envois ne contient ce que vous avez écrit : ni le texte, ni le titre, ni le nom d'un fichier, d'une image ou d'un thème.

La page « Bac à sable » enregistre dans votre navigateur la présentation que vous y écrivez : le texte, vos réglages de l'éditeur et l'origine d'une archive ouverte (adresse du studio, numéro de l'espace, nom et version de la présentation) dans `localStorage`, les images que vous ajoutez dans IndexedDB. Ni le texte ni ces images ne sont envoyés à Vignettes. Au premier ajout d'une image, la page demande à votre navigateur de garder ces données même quand le disque manque de place, et certains navigateurs vous posent alors la question. Elles restent dans votre navigateur jusqu'à ce que vous effaciez les données de ce site ou que le navigateur les efface lui-même.

Quand la présentation cite une image, une vidéo, un son ou une page web par son adresse complète, votre navigateur demande cette adresse au site qui l'héberge, qui reçoit aussi votre adresse IP. Quand un cadre, ou un média placé par `:layout` autre qu'une image d'un format courant, cite une adresse sans nom de site, ou quand vous cliquez sur un lien de la présentation écrit ainsi, votre navigateur la demande à Vignettes, qui ne la compte pas dans ses pages vues si elle n'est pas celle d'une page du site.

Pour toute question sur vos données, écrivez à %contact%.
