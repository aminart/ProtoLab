# Journal des modifications

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/). Les numéros de version suivent [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Modifié
- Un composant (et plus seulement un bouton) dont le texte est le libellé d’un lien du flow mène à l’écran visé.
- Les étapes Sources, Structure et Prototype laissent place à un éditeur unique : les écrans à gauche, l’aperçu au centre (Éditer / Tester), le chat, les interactions et les versions à droite.
- Les écrans s’importent un par un ou par page, en plusieurs exports Figma ; un export réimporté sous le même nom remplace l’ancien. Les projets existants gardent leur maquette.

### Ajouté
- Chat de l’éditeur : on clique un élément de l’aperçu et on décrit ce qu’il fait (lien vers un écran, règles d’un champ, liste remplie par les données, texte lié, données fictives) ; chaque demande montre ce qu’elle a changé et peut être annulée.
- Liste des interactions de l’écran : tout ce qu’il fait, d’un coup d’œil ; un clic sélectionne l’élément, la croix le retire.
- États des composants repris des variantes de la bibliothèque : erreur, survol, focus, désactivé, coché, en gardant les textes de l’instance.
- Bouton désactivé tant que le formulaire de l’écran n’est pas valide.
- Données fictives importées d’un tableau (CSV) ou d’un JSON.
- Arborescence Mapline : le fichier `.mapline` donne la liste des écrans prévus, rapprochés des frames par leur nom ; les écrans sans maquette, les modales et messages manquants et les maquettes hors arborescence sont signalés. Les liens de l’arborescence (enfants, autres chemins, écrans globaux) sont proposés, et le contenu attendu de chaque écran est donné au chat. Les flows sont facultatifs et ajoutent le parcours avec ses conditions.
- Vue d’ensemble : tous les écrans en miniatures, rangés comme l’arborescence, avec leurs liens câblés et ceux qui restent à câbler ; on y rattache une frame à un écran prévu et on y choisit l’écran de départ.
- Menu « Mène à » sous l’élément sélectionné : relier un élément à un écran sans le modèle IA, annulable comme une demande du chat.
- Onglet Interactions : les liens prévus depuis l’écran, câblés ou à câbler.
- Option « Le modèle lit les images » (modèle multimodal) : le chat reçoit une capture de l’écran avec l’élément sélectionné entouré ; « Tester la connexion » vérifie que le modèle lit les images.
- Vue d’ensemble : « Proposer des rapprochements » demande au modèle quelle maquette hors structure est quel écran prévu, d’après ses textes et, avec l’option, son image ; chaque proposition est à accepter.

### Ajouté (fidélité)
- Images de la maquette : importées en fichiers (nommés d’après leur référence Figma), en .zip, ou jointes au JSON par le script ; elles vont dans l’export HTML.
- Défilement repris de Figma : l’écran défile dans son cadre, les calques fixes restent en place, les calques « sticky » collent, les carrousels défilent ; les barres de défilement sont masquées.
- Superpositions : « Open overlay » ouvre l’écran par-dessus, à la position et avec le fond réglés dans Figma ; modales et messages Mapline aussi.
- Transitions entre écrans : fondu et glissement, d’après le prototype Figma.
- Composants interactifs : « changer pour » une autre variante, au clic ou au survol, lu dans la maquette et la bibliothèque ; le chat peut créer une bascule (accordéon) ou une sélection (onglets).
- Textes à plusieurs styles (mot en gras, lien).
- Comparer à Figma : superposition, différence, mesure de l’écart en pixels ; avec un modèle qui lit les images, description des écarts.

### Ajouté (comportements)
- Scénarios de test : listes vides, chargement lent (squelettes), service en panne (erreur de chargement, envoi refusé) ; au choix en mode Tester, dans le menu « Session » du plein écran ou dans l’adresse d’un export.
- Listes avec recherche, filtres activés au clic et tri.
- Textes qui affichent un nombre d’éléments ou un total.
- Affichage conditionnel : un élément n’apparaît que si une donnée a une valeur, ou pour certains profils.
- Profils de test (manager, demandeur…) : écran de départ propre, éléments réservés ; proposés d’après le document de contexte.

### Ajouté (export Figma)
- Script `scripts/export_figma.py` : exporte un écran, une section, une page ou une bibliothèque, avec les images et les rendus des écrans, en un fichier pour ProtoLab. Il passe par le proxy de l’entreprise (réglage, variable ou proxy du système) avec son certificat, et reprend seul quand Figma demande d’attendre. Double-clic : « Exporter depuis Figma.bat » ou « .command ».

### Ajouté (simplicité)
- Onglet Propriétés : régler avec des menus ce que fait l’élément sélectionné (lien, état au clic, règles d’un champ, texte affiché, liste, visibilité), sans le modèle IA, annulable.
- Relier un élément à un écran en le glissant sur la liste des écrans.
- Ctrl+Z (⌘Z) annule le dernier changement de l’écran.
- « Prêt pour un test ? » : écrans inatteignables, boutons sans effet, écrans sans sortie, formulaires sans règles, listes figées, avec un bouton pour corriger.
- « Tout rendre interactif » : le modèle passe sur chaque écran, un par un, chaque écran restant annulable.
- Démarrage guidé : les étapes jusqu’à une version prête pour le test.

### Modifié
- Vocabulaire de l’interface sans jargon : « maquette » au lieu de « frame », « élément » au lieu de « calque ».
- Une rangée de champs ou de boutons n’est plus prise pour une liste de données.

### Corrigé
- Un texte qui mène à un écran (« Annuler », « Mot de passe oublié ? ») est cliquable dans le prototype.
- Quand le serveur ne répond plus, un message en français explique quoi faire, au lieu de « Failed to fetch ».
- Exports réels de l’API Figma : la taille automatique des textes (rangée dans leur style) est respectée, et les lignes sont dessinées à leur place.

### Ajouté
- Lancement sur Mac : scripts `install_mac.sh` et `start_app_mac.sh`, double-clic sur « Lancer ProtoLab.command », guide pas à pas (README_MAC.md).
- Sur Mac, la clé API est rangée dans le trousseau de session.
- Design system global et bibliothèque projet en plusieurs fichiers : autant de fichiers de tokens ou de composants qu’il faut, déposés un par un, en .zip ou en dossier entier ; chaque fichier se retire seul, un fichier réimporté sous le même nom remplace l’ancien.
- Les alias de tokens (« {color.brand.primary} ») sont résolus d’un fichier à l’autre, et de la bibliothèque projet vers le design system global ; les alias sans cible sont signalés.

## [0.1.0] - 2026-11-12

### Ajouté
- Projets : document de contexte et specs de SpecGen, maquette Figma (JSON de l’API REST), bibliothèque du projet ; tout est enregistré sur le poste.
- Structure lue sans IA dans le diagramme Mermaid du contexte : modules, écrans, navigation au travers des décisions et des actions système.
- Rattachement automatique des écrans aux frames et aux specs par leur nom, corrigeable à la main ; écran de départ, exclusion d’écrans.
- Conversion des frames Figma en écrans : auto-layout en flexbox, textes, ombres, contours, dégradés, icônes (avec `geometry=paths`), interactions de prototype.
- Points à vérifier avant de générer : écrans sans maquette, frames hors du flow, zones sans auto-layout, liens Figma absents du flow, composants introuvables.
- Design system global (composants, variables Figma ou tokens) partagé par tous les projets.
- Modèle IA (compatible OpenAI, comme SpecGen) : objets métier et données de départ tirés du contexte ; règles des champs, effet des boutons, listes liées aux données et textes de détail, écran par écran.
- Lecteur de prototype : saisie, messages d’erreur, données partagées entre les écrans, destinations conditionnelles, réinitialisation.
- Versions figées, mode test plein écran et export HTML autonome.
