# Journal des modifications

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/). Les numéros de version suivent [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté
- **« Essayer avec un exemple »** sur l’accueil ouvre une petite boutique prête à modifier. « Comment obtenir ce fichier ? » dit comment exporter sa maquette depuis Figma.
- **Liens proposés dans un bandeau** : un projet s’ouvre toujours dans l’éditeur, sur un écran. Le bandeau « 12 liens proposés » permet de les voir ou de tous les accepter, et attend la réponse.
- **Texte automatique modifié** : un message prévient que le texte ne suivra plus ses données, avec « Annuler » et « Modifier la donnée ».
- **Bloc pâle expliqué** : « Caché au départ dans Figma », avec le clic qui le fait apparaître.
- **« Partager »**, à côté d’« Essayer » : demander un avis, commentaires reçus, exports HTML et React.
- **Miniature** devant chaque écran de la liste ; l’accès à la carte reste toujours visible en bas.
- **« Ce choix retient »** : un élément qui range des valeurs dans des variables Figma (le jour, l’heure) les montre dans le panneau de droite, où elles se changent, avec les écrans qui les affichent.
- **« Affiche »** : un texte qui montre une valeur retenue dit de quel écran elle vient, et y mène.
- **« Composants et design system »** est dans le menu « … » de tous les projets, y compris ceux venus du plugin Figma. Le design system s’y ouvre aussi, avec ce à quoi il sert ; dans un projet, il quitte le menu du nom.
- **Composants React dans le design system** : importés une fois, ils sont proposés dans tous les projets, à poser sur un écran ou à relier. Le lien avec un composant Figma vaut aussi dans tous les projets ; chacun peut garder ses calques Figma.
- **Design system en plusieurs fichiers** : une seule zone reçoit tout à la fois (React, bibliothèque Figma, couleurs, dossier entier) et range chaque fichier. Les fichiers React encore manquants sont listés ; ajoutés plus tard, même un par un et sans leur dossier, ils sont retrouvés. Les données `.json` lues par un composant sont reprises, et un fichier remplacé est annoncé.
- **Ce qu’un clic transmet, écrit sur l’écran** : une heure choisie dit « Vers « Confirmation », avec Jour et Heure ». La date de la confirmation dit « Vient de « Choisir un créneau » » et y mène.

### Modifié
- **Menu « … »** : « Données » et « Comportement » remplacent « Données et saisie », « Réglages du prototype », « Automatismes » et « Interactions de l’écran ». « Comportement » a deux vues, « Cet écran » et « Tout le prototype », et reste ouvert d’un écran à l’autre.
- **Ce que les clics transmettent** se lit pour tout l’écran dans « Comportement », avec les textes remplis par un clic et l’écran d’où ils viennent.
- **« Affiche »** propose d’abord les données qui conviennent au texte ; « Autres données… » cherche dans toutes.
- **Page Données** : un sommaire, à partir de 4 listes.
- **« Champ à remplir »** est dans « Plus de réglages », sauf pour un élément déjà à remplir.
- **Changements immédiats** : un texte, un lien ou un élément masqué se voit tout de suite, et seuls les écrans changés sont rechargés.
- **Relier les écrans** montre d’abord les seuls liens proposés ; « Tous les écrans » ajoute ceux qui existent. « Prêt pour un test » s’y trouve pour les projets venus de Figma, qui n’ont plus de « Plan des écrans » en double. Le plan reste pour les projets Mapline ou rangés en cartes.
- **Bouton « + »** : deux choix, « Nouvel écran » et « Importer des fichiers ». Chaque fichier est reconnu, documents `.md` compris.
- **Bloc ajouté** : ses réglages s’ouvrent sous la palette, qui reste là.
- Un élément cliquable s’appelle « Bouton » ou « Carte cliquable » plutôt qu’« Élément », et le panneau rappelle que le style se change dans Figma.
- Les **profils de test** se règlent dans l’onglet Tests, « Plus de réglages ».
- **Vocabulaire** : « Situation » partout au lieu de « Scénario », « Options de l’essai » au lieu de « Session ». « Quitter » se voit mieux dans l’essai.

### Corrigé
- L’étiquette bleue de l’élément choisi ne cache plus le texte ou le bouton d’à côté. Sans place pour ses mots, elle devient une flèche, qui s’ouvre au survol.
- « Prêt pour un test » ne compte plus une barre de menu comme un bouton sans effet quand ses entrées mènent quelque part.
- Choisir un autre écran « Au clic » n’arrête plus la mise à jour des valeurs retenues (la date ne suivait plus). De même pour un bouton qui vérifie un formulaire.
- Changer le texte d’un élément (« 09:00 ») change aussi ce qu’il retient.
- Un texte qui affiche une variable Figma ne propose plus une saisie sans effet.

## [0.8.0] — 2026-12-30

### Ajouté
- **Suivre l’IA pendant qu’elle travaille** : chaque demande dit ce que fait le modèle (il se charge ou lit, il réfléchit, il écrit), depuis combien de temps, et si le service ne répond plus. « Arrêter » interrompt aussi le calcul du modèle.
- **Automatismes expliqués** : un élément qui réagit tout seul dit pourquoi, dans la partie « Automatique » du panneau de droite, avec une case pour le désactiver.
- **« Automatismes »** dans le menu « … » remplace « Liens automatiques » : une case par famille pour tout le prototype, et les éléments concernés. Les gestes du téléphone s’y règlent aussi.
- **« Pourquoi ? »** dans Essayer explique ce qui vient de réagir et permet de le désactiver sur place. Absent des tests et des fichiers exportés.
- Ce qui est désactivé redevient comme dessiné, partout, le reste après un réimport Figma et s’annule.

### Corrigé
- **Modèle lent** : une longue réponse n’est plus coupée au bout du délai ni redemandée en silence. Le délai des Paramètres compte désormais le temps sans aucun signe du modèle.
- **Échec d’une demande** : il reste affiché dans les demandes à l’IA et dit quoi vérifier (service arrêté, modèle introuvable, clé refusée).
- Le projet reste modifiable pendant que l’IA décrit un écran, écrit un composant ou compare des maquettes.
- Une réponse qui arrive après un changement d’écran ne s’affiche plus dans les demandes du mauvais écran.
- **Code React enregistré ou importé** : il s’annule, avec les flèches ou « Annuler » dans le message. L’ancien code n’est plus perdu.
- Fichier de commentaires : « Léa » donne « commentaires-lea.json », et non plus « commentaires-le-a.json ».
- Règle mal écrite : le message cite le mot inconnu (« poids »), et non plus son article (« le »).
- « Le texte de la maquette », « Aucune action », « Les éléments de la maquette », « Retirer les règles » et la croix des interactions refusaient de retirer ce que ProtoLab avait lu seul dans la maquette.

### Interne
- Tests du lecteur : la logique (Vitest) et des parcours dans un vrai navigateur, dans l’app et sur un fichier exporté (Playwright), lancés à chaque pull request.
- `Player.tsx` et `main.py` découpés par sujet, sans changement pour l’utilisateur.

## [0.7.1] — 2026-12-30

### Ajouté
- **Données cohérentes partout** : une carte « Prochain rendez-vous » ou « Dernière commande » suit les ajouts et les annulations, et « 3 résultats » compte ce qui est vraiment affiché.
- **Chercher, filtrer, trier** : le champ « Rechercher », les puces, « Trier par » et les titres des colonnes de la maquette agissent sur la liste, sans rien régler.
- **Règles en français** : « Si motif est Suivi et praticien est Dr Martin, alors aller à Confirmation ». La suite de la phrase est proposée. Les règles savent aussi calculer, et un texte peut afficher un calcul. Elles remplacent « Ajouter un cas particulier » ; les cas déjà créés restent.
- **Gestes du téléphone** : tirer pour actualiser, balayer depuis le bord pour revenir, balayer un élément ou le garder appuyé.
- **Partager pour avis** : un fichier à envoyer, sur lequel on touche un endroit pour le commenter. Les commentaires reçus s’affichent à leur place, écran par écran, dans le menu « … ».
- **Champs détectés tout seuls** : un cadre dessiné comme un champ (sous un libellé, ou avec un exemple comme « nom@exemple.fr ») se remplit dès l’import, quel que soit le nom de son calque.
- **Tableaux de données** : les lignes dessinées une par une dans Figma (praticiens, rendez-vous, documents) deviennent des tableaux dans « Données et saisie ». On y change, ajoute ou supprime une ligne, et les écrans suivent, avec le dessin, les liens et les filtres de la maquette.
- **Plusieurs réservations** : une ligne « Nouvelle réservation » faite de variables Figma se répète pour chaque réservation. Un élément ajouté a son propre détail et s’annule seul.
- **Le prototype garde ses données** sur l’appareil d’une visite à l’autre, jusqu’à « Réinitialiser ». Jamais les mots de passe, et jamais dans un test utilisateur.

### Corrigé
- **Bordures** : l’épaisseur que Figma compte dans la mise en page prend sa place. Les écrans ne se tassent plus de quelques pixels du haut vers le bas.
- **Blocs cachés dans Figma** par une variable : ils sont pâles dans l’éditeur et ne comptent plus dans la comparaison à Figma.
- **Textes perdus à l’export** : Figma vide les textes que les interactions mettent dans des variables (motif, date, heure). ProtoLab les retrouve dans l’élément cliqué, et le plugin les exporte désormais.
- **Écran de départ** : celui du flow Figma, sinon l’écran de connexion, plutôt que le premier de la page.
- **Mot de passe** : un cadenas dessiné avant le texte n’est plus pris pour l’œil qui affiche le mot de passe.
- Une rangée de filtres (« Tous · … ») n’est plus prise pour une liste de données.
- Un menu de cartes qui mènent à des écrans différents n’est plus pris pour une liste de données.
- Les liens proposés ne sautent plus les étapes à venir d’un parcours et ne prennent plus « Aller / Retour » pour un retour en arrière.

## [0.7.0] — 2026-12-30

### Ajouté
- **Le prototype se souvient** : le prénom tapé à la connexion se retrouve dans « Bonjour Camille », l’e-mail dans le compte. « Ajouter au panier » (ou aux favoris) remplit la liste avec la photo et le prix de l’article choisi ; quantités, « Retirer », total, « 2 articles » et pastille du menu suivent, et la commande confirmée vide le panier.
- **Panier vide, Connexion erreur** : un écran nommé ainsi devient un état de l’écran « Panier » ou « Connexion » et s’affiche au bon moment.
- **Cas particuliers sans code** : sur un bouton, « si le mot de passe n’est pas… » affiche un message ou mène à un autre écran.
- **Comparer à Figma, tous les écrans à la fois** (menu « … ») : chaque écran à côté de son image Figma, les plus différents d’abord, les écarts en rouge avec le nom des calques, la police ou l’image absente.
- **Un écran ou un bouton redessiné dans Figma est reconnu** au réimport, même avec un nouvel identifiant : ses liens et ses réglages restent. Ceux dont l’élément a disparu sont listés avant de valider.
- **Plein écran sur téléphone** : le fichier HTML exporté, ouvert sur un téléphone, remplit l’écran. La maquette s’adapte à sa taille, le menu du bas reste visible et seul le contenu défile. Les réglages de l’essai tiennent dans un trait discret au bord droit ; pendant un test, les boutons du participant passent au-dessus de la maquette.
- **Menu immobile** : le menu du bas, reconnu même s’il n’est pas fixé dans Figma, ne bouge plus d’un écran à l’autre quand les deux écrans ont le même.
- **Les deux écrans glissent ensemble**, comme dans une app, au lieu d’un seul ; « Retour » fait l’inverse et retrouve la page où on l’avait laissée. Les transitions Figma Move, Push et Slide (In et Out) ont chacune leur mouvement.
- **Le détail suit l’élément cliqué** : cliquer « Paris » dans une liste ouvre l’écran de détail avec les textes et la photo de Paris, et les écrans suivants en parlent aussi (« Votre trajet vers Paris est réservé »). ProtoLab retrouve dans le détail dessiné les textes d’un élément de la liste. Une seule carte reliée dans Figma suffit pour toute la liste. Vaut aussi dans les exports HTML et React.
- **Polices des maquettes** : Inter, Open Sans, Montserrat, DM Sans, Nunito, Nunito Sans, Work Sans, Source Sans 3, Manrope, Plus Jakarta Sans, Raleway, Rubik, Poppins et Lato sont livrées avec l’app et les exports. Une police absente est signalée ; son fichier s’ajoute avec le dossier, ou dans « Fichiers importés ».
- **Boutons sans lien** : ils réagissent à l’appui, comme les autres.
- **Import d’un dossier** : sur l’accueil ou dans la liste des écrans, on dépose le dossier (ou un .zip) de sa maquette Figma. ProtoLab reconnaît les écrans, les images, les bibliothèques, le projet Mapline et les données, et dit ce qu’il laisse de côté.
- **Relier les écrans, en flèches** : tous les écrans côte à côte avec leurs liens. On tire une flèche d’un élément jusqu’à un écran (ou on clique l’un puis l’autre) ; le rond au départ d’une flèche la retire. S’ouvre après un import, et depuis la colonne des écrans.
- **Liens proposés après l’import** : pour les éléments qui ne mènent nulle part, ProtoLab propose un écran d’après les textes, les noms et la place des écrans dans Figma, sans IA. Ils sont en pointillé sur cette vue ; « Relier et essayer » les ajoute, et s’annule en une fois.
- **Test à envoyer** : un fichier HTML avec la consigne et le prototype, que le participant ouvre sans ProtoLab. Il renvoie un petit fichier de résultats (écrans vus, clics, commentaire ; jamais ce qui est tapé), à déposer dans l’onglet Tests.
- **Décrire un composant React** : dans Composants, « Écrire un composant React » ou « Modifier » demande à l’IA ce que le composant doit faire. Le code est vérifié, l’aperçu se manipule, et rien n’est enregistré avant « Enregistrer ». Une erreur d’affichage peut être renvoyée à l’IA pour correction.
- **Convertir en React** : un composant Figma devient un composant React modifiable, sans IA, avec ses styles, ses textes et ses variantes ; on peut ensuite décrire à l’IA le comportement à ajouter. Rien n’est converti ni relié sans demande.
- **Aperçu pendant l’écriture** d’un composant React, avec ou sans IA.
- **Champ à remplir** : dans les réglages d’un élément, une case rend n’importe quel cadre, rectangle ou texte de la maquette saisissable dans Essayer, les tests et les exports, même si son calque n’est pas nommé « Input » ou « Champ ». Décochée, elle retire un champ reconnu à tort. Le réglage reste après un réimport Figma.

### Modifié
- **L’accueil commence par la maquette Figma** ; « Commencer sans maquette » crée un projet vide. Les réglages de l’IA ne s’ouvrent plus au premier lancement : ils restent dans Paramètres.
- **Plugin Figma en un bouton** : « Exporter » prend les écrans sélectionnés, ou toute la page si rien n’est sélectionné. Le reste est replié sous « Options ». Textes de publication dans `figma-plugin/publish/FICHE.md`.
- **Libellé au-dessus d’un champ** : un texte placé juste avant un champ (« E-mail * ») donne son nom et sa règle, même s’il n’est pas dans le même calque.
- **Onglet Tests en une seule page** : la consigne, le fichier à envoyer, puis les résultats. La version du prototype est gardée toute seule à chaque envoi ; écran d’arrivée, chemin attendu, profil et versions sont dans « Plus de réglages ». Le suivi en direct dans l’app disparaît ; les séances déjà enregistrées restent visibles.
- **Interface plus simple, une seule barre** : le nom du projet ouvre le menu de l’app (projets, design system, paramètres, mode sombre) ; Prototype et Tests au centre ; Annuler, Rétablir, « Essayer » et le menu « … » à droite.
- **Un panneau de droite sans onglets** : les blocs à ajouter ou, dès qu’un élément est sélectionné, ses réglages. « Modifier le composant » ouvre le composant de l’élément.
- **L’IA en une ligne sous l’écran**, à la place de l’onglet Chat ; les demandes s’ouvrent au-dessus.
- **« Essayer » ouvre le plein écran**, à partir de l’écran ouvert ; profil, scénario, format et variables sont dans « Session ». Le mode Essayer à l’intérieur de l’éditeur disparaît.
- **Arbre** : ouvert depuis la liste des écrans, avec un seul bouton « À corriger » à la place des compteurs ; construire ou recommencer l’arbre, rendre tout interactif et le zoom sont dans des menus.
- **Composants** : un seul aperçu, les réglages courants d’abord ; type, animation, états ajoutés, variantes et écarts avec Figma sont repliés. La liste n’est plus découpée en atomes, molécules et organismes.
- Les fichiers importés et les profils de test sont dans le menu « … ».
- **Un projet vide mène au premier écran** : « Téléphone », « Tablette » ou « Ordinateur » le crée et l’ouvre d’un clic ; l’import Figma est proposé en dessous.
- **« Relier à un écran »** est écrit sur la flèche, qui se place à côté de l’écran et dit ensuite où mène l’élément. Elle n’apparaît plus sur les champs, où l’on écrit.
- **Des mots courants** : « Plan des écrans » (l’arbre), « Fenêtre » (la modale), « Nom du champ » et « Texte d’exemple » (Label, Placeholder), « Modifier partout où il est utilisé » (le composant), « Nouvel écran » (écran libre).

### Corrigé
- **Comparaison à Figma** : la mesure utilise les polices de la maquette et ne compte plus un texte décalé de moins d’un pixel.
- Une liste dessinée sans auto layout ne superpose plus ses lignes, y compris dans le projet React exporté.
- Un écran renommé dans Figma remplace l’ancien et garde sa place au réimport.
- **L’IA ne dit plus « c’est fait » quand rien n’a changé** : sans modification utilisable, la demande est refaite une fois, puis l’app dit que rien n’a changé et ce que l’IA sait régler.
- Un écran ou une zone de formulaire nommés « Saisie » ou « Recherche » n’étaient plus qu’un seul champ : leurs champs et leurs boutons marchent.
- Un champ vide dans la maquette (sans texte d’exemple) et un champ dupliqué se remplissent.
- Le message d’erreur d’un champ sans libellé s’affiche sous le champ, plus à l’intérieur.
- Après une saisie refusée, le premier clic sur un bouton n’est plus perdu : le message d’erreur attend la fin du clic (Essayer, tests et exports).
- **Test de connexion avec un modèle qui réfléchit** (gemma4, par exemple) : il a la place de répondre, et n’est plus signalé à tort comme incapable de lire les images ou d’écrire du JSON.
- **Taille de prompt** : le test signale un service qui coupe les longues requêtes sans le dire, comme Ollama quand sa longueur de contexte est trop courte.

## [0.6.0] — 2026-12-28

### Ajouté
- **IA locale** : les Paramètres proposent « IA locale » (Ollama, LM Studio…) ou « IA d’entreprise ». Une IA locale ne demande que son adresse et le nom du modèle ; elle est appelée directement, sans clé, certificat ni proxy.
- Un certificat enregistré peut être retiré sans effacer les autres paramètres.

### Modifié
- **Clé API et certificat facultatifs** : seule l’URL du service est obligatoire. Le test de connexion dit si le service demande une clé ou un certificat.

## [0.5.0] — 2026-12-28

### Ajouté
- **Exporter le projet React** (menu « … ») : un ZIP avec un projet Vite qui se lance, un fichier par écran, vos composants React, les données fictives, la navigation et les formulaires.
- **Modifier un écran Figma comme un écran libre** : ajouter des blocs et des composants, changer un texte. Tout reste après un réimport ; « Revenir à Figma » le retire.
- **Décrire un écran** : avec un modèle IA connecté, « une liste de demandes avec un filtre » devient des blocs, à la création d’un écran ou dans la palette.
- **Tirer une flèche** de l’élément sélectionné vers un écran pour les relier, ou vers « Nouvel écran » pour le créer.
- **Double-clic** sur un texte de l’aperçu pour le changer ; blocs à glisser depuis la palette ; Alt et les flèches pour déplacer, Suppr pour retirer.
- **Onglet Tests**, à part de la création du prototype : préparer un test sur une version figée, avec des tâches écrites à la main ou tirées d’un flow Mapline ; ouvrir la fenêtre du participant ; suivre la séance (écrans, clics, clics à côté, erreurs), prendre des notes et noter la réussite de chaque tâche ; lire la synthèse (réussite, durée, clics à côté, écrans les plus longs) et l’exporter en CSV.
- **Écrans libres** : « Nouvel écran libre » crée un écran à la taille voulue (iPhone, Android, tablette, bureau ou personnalisée). On y pose des blocs simples, les composants du design system et les composants React, on les déplace à la souris, dans des groupes en ligne ou en colonne ou librement. Un écran libre se relie, se teste et s’exporte comme une maquette, et un projet peut commencer sans Figma.
- **Composants React** (vue Composants) : importer des fichiers `.tsx`, `.jsx`, `.ts`, `.js` et `.css`, ou écrire un composant dans l’app. Leurs propriétés sont lues dans leur code. Chaque composant Figma peut être relié à un composant React, propriété par propriété : ProtoLab propose, rien n’est relié sans validation. Le composant React remplace alors les calques dans tout le prototype, y compris dans les tests et l’export HTML ; les calques restent en secours s’il échoue.
- **Réimport au choix** : chaque changement venu de Figma (texte, style, calque ajouté ou retiré, écran) se prend ou se laisse. Un refus est retenu au réimport suivant, et « Revenir aux maquettes d’avant le dernier import » échange les deux versions.
- **Police Roboto livrée avec l’app** et dans les exports HTML : plus aucun appel à Google Fonts.

### Modifié
- **Un seul mode d’édition** : « Composer » et « Relier » disparaissent, il reste Éditer et Essayer.
- **Propriétés** : le texte, l’aspect et l’action au clic d’abord ; le reste est replié sous « Plus de réglages ».
- **Éditeur plus simple** :
  - trois vues, Écrans, Arbre et Composants, à la place du parcours numéroté ; les composants Figma et React sont au même endroit ;
  - un seul bouton « Ajouter » pour créer ou importer, à la place des zones de dépôt ; les sources importées sont repliées en bas de la colonne ;
  - le panneau de droite n’apparaît que pour un élément sélectionné, le chat ou la liste des interactions ;
  - les réglages du prototype, les liens automatiques et l’export HTML sont dans le menu « … » ;
  - l’absence de modèle IA est signalée une fois, en haut à droite, sans bandeau.
- L’étape « Tester » et l’onglet « Versions » de l’éditeur sont remplacés par l’onglet Tests ; dans l’éditeur, le bouton « Tester » s’appelle « Essayer ».
- **Plugin Figma publiable** : le plugin « Proto Export » n’accède plus à aucun réseau et ne connaît plus ProtoLab. Il enregistre des fichiers génériques : le JSON de l’API Figma (écrans, avec géométrie des icônes, variables, images et rendus), un ZIP de bibliothèque (composants et variables), ou un format structuré simplifié. Son interface est en français ou en anglais, selon la langue de Figma. Il peut être publié sur la communauté Figma.
- **Import dans ProtoLab** : le fichier du plugin s’importe comme un export Figma ; chaque écran y devient un export à part, et le premier export du plugin met le projet en mode direct.

- **Une seule vue Arbre** : elle réunit l’arborescence et l’ancienne vue d’ensemble (liens de chaque écran, « Prêt pour un test ? », rapprochements, « Tout rendre interactif »).
- **Mêmes mots partout** : on parle de « lien » et de « relier », dans l’éditeur, le chat et les messages.
- **Aperçu** : « Ajuster » ou « 100 % » quand l’écran dépasse la place disponible ; la colonne de gauche se replie ; recherche d’un écran à partir de 10 écrans.
- **Adresses** : chaque écran, vue, test et séance a la sienne ; Retour et le rechargement de la page gardent l’endroit où l’on était. Les paramètres ne s’ouvrent seuls qu’une fois.
- **Tests** : terminer une séance au milieu d’une tâche demande son résultat ; un test dont le prototype a changé depuis, ou une tâche sans consigne, est signalé ; les clics à côté se distinguent par leur forme, pas seulement par leur couleur.

### Supprimé
- **Liste « Démarrage »** dans l’éditeur ; « Prêt pour un test ? » garde les points à corriger.
- **Paramètres › Liaison avec Figma** et les routes `/api/import/figma…` : le plugin n’envoie plus rien à ProtoLab.

### Corrigé
- **Liens gardés quand l’arborescence change** : importer ou retirer un projet Mapline, créer l’arbre ou déplacer une maquette sur une autre carte ne fait plus disparaître les liens, les réglages, le chat ni les blocs ajoutés d’un écran. Les liens déjà perdus reviennent à l’ouverture du projet.
- **Réimport Mapline** : une carte garde sa maquette d’« Autre format », et les cartes ajoutées à la main restent sous leur carte parente.
- **Tests** : l’écran où commence une tâche n’est plus compté « hors du chemin attendu ».
- **Miniatures de l’arbre** : les textes ne sont plus centrés, ils s’affichent comme dans l’écran.
- **Onglets** : revenir sur l’onglet choisi dans la maquette éteint bien l’autre.
- **Une suppression s’annule** : écran, import, images, bibliothèque, contexte, specs ou composant React reviennent avec leurs fichiers par « Annuler ».
- Un clic qui ne change rien à l’écran est compté dans la synthèse au lieu de passer pour un clic réussi.
- **Clavier et lecteurs d’écran** : dans l’aperçu, les flèches parcourent les éléments, Entrée sélectionne et Échap désélectionne ; titres, onglets et petits boutons sont corrigés.

### Sécurité
- Le code des composants React importés ne tourne ni sur le serveur ni dans la page de ProtoLab, mais dans un cadre isolé : il ne peut lire ni les projets, ni la clé API, ni appeler Internet.
- Les séances de test n’enregistrent jamais ce que le participant tape, seulement le nom des champs remplis.
- Plus aucune route n’accepte de requête sans origine (« null ») : l’exception faite pour le plugin est retirée, et `backend/securite.py` redevient identique à celui des autres apps de la suite.

## [0.4.0] — 2026-12-18

### Ajouté
- **Application Mac** : chaque version publie aussi `ProtoLab.app`, pour Mac Intel et pour Mac Apple (M1 et suivants), macOS 12 Monterey ou plus récent. Plus besoin d’installer Python ni Node.js sur Mac.
- **Listes riches** : photos, icônes, couleurs et variantes propres à chaque élément d’une liste restent fidèles ; chaque donnée prend celles de l’élément de la maquette qui lui ressemble.
- **Glisser et carrousels** : « glisser » de Figma devient un vrai geste ; les rangées qui défilent horizontalement s’aimantent et se glissent à la souris.
- **Variables et conditions Figma** : définir une variable, si / sinon, changer de mode (clair / sombre) ; textes, visibilité et couleurs liés aux variables. Le plugin envoie les variables utilisées.
- **Glisser-déposer dans les listes** : réordonner, ou déplacer une carte vers une autre colonne (kanban), à la souris ou au doigt (appui long puis glisser ; un balayage rapide fait défiler) ; repéré seul (poignée, colonnes de mêmes cartes) ou activé dans Propriétés › Liste.
- **Vrais contrôles** : liste déroulante (choix réglables dans Propriétés ou repris d’une colonne de données), curseur, « Joindre un fichier », œil du mot de passe.
- **Rien à préparer dans Figma** : en mode direct, les listes sont repérées seules (éléments identiques qui ne diffèrent que par leurs textes ; un menu dont chaque élément mène ailleurs reste tel quel), leurs colonnes nommées d’après leur contenu (montant, date, e-mail…) et renommables dans « Données et saisie ». Un texte peut reprendre une saisie depuis Propriétés › Affiche › Ce qui a été saisi, en remplaçant seulement une partie (« Marie » dans « Bonjour Marie »).
- **Mode direct** (projets alimentés par le plugin Figma) : l’import est un prototype prêt à tester. Le parcours devient Importer → Données → Ajuster → Tester, et le projet s’ouvre directement en test.
- **Toutes les interactions du prototype Figma** jouent dans ProtoLab : survol et appui (« tant que »), pointeur qui entre ou sort, après un délai, touche du clavier, plusieurs actions par interaction ; ouvrir, échanger ou fermer un overlay, défiler jusqu’à un calque, changer de variante. Les transitions gardent leur durée et leur courbe (ease-out, ressorts…), et l’animation intelligente joue aussi quand un composant change de variante.
- **Saisie réutilisée** : ce qui est tapé dans un champ est retenu sous son nom ; un texte `{{nom}}` l’affiche, un champ du même nom sur un autre écran est prérempli.
- **Champs et validation lus dans Figma** (mode direct) : le libellé donne le nom et la règle (« E-mail * » : e-mail obligatoire) ; « Valider », « Envoyer », « Se connecter »… vérifient les champs avant de suivre le lien Figma. Un formulaire qui a les champs d’une liste de l’écran suivant y ajoute un élément.
- **Données lues dans les calques** : `{{commandes[]}}` (liste), `{{montant}}` (champ d’un élément), `{{client.nom}}` (donnée affichée). Les valeurs de la maquette forment le jeu de données de départ.
- **Données et saisie** (nouvelle étape) : ce qui a été lu dans Figma, écran par écran, et le jeu de données, à **générer avec l’IA** à partir des valeurs de la maquette et du contexte, à importer, ou à remettre comme dans la maquette.
- **Plugin Figma « Proto Export »** (dossier `figma-plugin/`) : on sélectionne des écrans dans Figma et ils arrivent dans ProtoLab en un clic, sans jeton Figma ni proxy. Le plugin ajoute les écrans reliés par les liens de prototype, la géométrie des icônes, les images et les rendus des écrans. Les écrans d’un même fichier Figma vont toujours dans le même projet, et renvoyer un écran remplace seulement celui-là. Il peut aussi télécharger un fichier à importer, ou exporter un ZIP ou un JSON pour d’autres outils.
- **Bibliothèques depuis Figma** (onglet « Bibliothèque » du plugin) : les composants d’un fichier, avec leurs variantes, et ses variables (couleurs, tailles, textes, modes) partent vers le design system ou la bibliothèque d’un projet. Les variables sont lues directement dans Figma, sans l’offre Enterprise. Renvoyer le même fichier remplace l’import précédent.
- Le plugin propose la liste des projets : les écrans vont dans le projet choisi, ou automatiquement dans celui du fichier Figma.
- **Paramètres › Liaison avec Figma** : l’adresse et la clé à coller dans le plugin, avec « Créer une nouvelle clé ».
- Les adresses `/?projet=…` et `/?page=libraries` ouvrent directement un projet ou le design system (bouton « Ouvrir dans ProtoLab » du plugin).

### Sécurité
- Le plugin Figma n’a pas d’origine web (« null »), comme une page piégée placée dans un cadre isolé. Seules les routes du plugin (`/api/import/figma…` : import d’écrans, de bibliothèque, liste des projets) l’acceptent, et seulement avec la clé de liaison du poste : sans elle, rien n’est importé. Toutes les autres routes refusent toujours ces requêtes.

### Corrigé
- Le chargement après un clic se voit aussi sur un bouton qui a une variante « Chargement » (le libellé gardé de l’instance la rendait identique au repos).
- Arbre : pendant un glisser, la zone « Autre format » apparaît sous les états et ne déplace plus la zone visée (une variante pouvait atterrir en « autre format »).

## [0.3.0] — 2026-12-16

Construire un prototype sans tout câbler à la main : l’arbre range les maquettes, les composants se règlent une fois, le prototype s’anime.

### Ajouté
- **Arbre du prototype** (nouvel onglet, avant « Écrans ») : des cartes venues de Mapline ou créées à la main, sur lesquelles on glisse les maquettes Figma depuis un tiroir. La première maquette d’une carte est son écran, les suivantes ses états (vide, erreur, filtre ouvert…). Les maquettes de même nom sont rangées d’office, les autres proposées.
- **Composants** (nouvel onglet) : chaque composant des maquettes, rangé en atomes, molécules et organismes, se règle une fois pour toutes ses instances :
  - son type (bouton, champ, case à cocher, interrupteur, onglet, carte, personnalisé, statique), détecté puis modifiable ;
  - la variante de chaque état (repos, survol, appui, focus, désactivé, erreur, coché…), trouvée par son nom ou choisie, et des états personnalisés au clic ou au survol ;
  - l’animation entre états (aucune, douce, dynamique) ;
  - l’apparence de chaque calque par état (fond, texte, bordure, arrondi, marges, ombre…) sans réimporter Figma, avec la liste des écarts à reporter dans Figma et « Revenir à Figma ».
  Un aperçu de l’état et un aperçu « Essayez-moi » montrent le résultat ; les molécules indiquent les composants qu’elles contiennent.
  Les composants des bibliothèques pas encore utilisés dans un écran se règlent d’avance : ils sont reconnus automatiquement dès qu’un écran importé les contient. Recherche dans la liste.
- Les liens se déduisent de l’arbre (parent → enfants, écrans globaux, parcours Mapline) ; un état « vide », « erreur » ou « chargement » est montré dans le scénario de test correspondant.
- **Parcours guidé** : en haut de l’éditeur, les étapes Importer, Arbre, Composants, Interactions et Tester, chacune avec ce qui reste à faire (cartes sans maquette, composants à vérifier, problèmes avant un test).
- **Câblage par l’arbre** : sans lien Figma, « Retour », « Annuler », « Fermer » reviennent à la carte parente (ou ferment la modale), et « Valider », « Envoyer », « Enregistrer » mènent à la carte suivante ; un bouton au nom d’une carte enfant y mène. Chaque règle se coupe dans « Câblage auto ».
- **Actions en un clic** dans Propriétés : aller à un écran, ouvrir une modale ou un message, envoyer le formulaire, afficher un état, supprimer la ligne, revenir, aucune action.
- **Annuler / Rétablir pour tout le projet** (boutons en haut, Ctrl+Z et Ctrl+Maj+Z) : cartes, maquettes rangées, composants, interactions, chat. Les fichiers importés ne sont pas concernés.
- **Réimport Figma avec différences** : un nouvel export d’écrans déjà importés montre d’abord ce qu’il change (textes, éléments ajoutés ou retirés, écrans nouveaux ou retirés, interactions gardées ou perdues). En cas de conflit avec une retouche de composant, on choisit « Garder ma retouche » ou « Prendre Figma ». Rien n’est appliqué avant validation.
- **Mise en page dans ProtoLab** (Propriétés › Mise en page) : monter, descendre, masquer ou dupliquer un bloc, pour essayer une variante sans repasser par Figma ; les changements sont listés, avec « Revenir à Figma ».
- **Transitions entre écrans** (Réglages) : instantané, fondu, glissement (« Retour » repart dans l’autre sens) ou **animation intelligente** : les calques de même nom glissent et changent de taille d’un écran à l’autre, l’élément cliqué devient celui de l’écran suivant. Une transition peut aussi se choisir sur un lien.
- **Chargement après un clic** : un bouton qui envoie ou avance tourne un instant (variante « Chargement » du composant si elle existe), 3 s dans le scénario « Chargement lent » ; dans « Service en panne », l’écran passe à son état « erreur » après l’envoi.
- **Variables du prototype** (Réglages) : oui/non, choix ou nombre (connecté, rôle, panier). Un bouton les change (« Changer une variable »), un élément s’affiche selon elles (Visible), et on les change à la main pendant le test.
- **Mobile et desktop** : une carte de l’arbre reçoit un « autre format » ; les liens et comportements valent pour les deux (calques de même nom). En test, le format suit la largeur de la fenêtre ou se force.
- Script d’export Figma : sous Windows, il passe par curl.exe, avec le proxy de Windows, l’authentification de la session (NTLM, Kerberos) et les certificats de Windows, comme un script curl existant. Les options de l’ancienne commande curl se reprennent dans `"curl_options"`. Un fichier d’exemple `export_figma.exemple.json` est fourni.

### Corrigé
- Annuler après un import Figma ne fait plus disparaître l’export importé de la liste.
- Deux changements envoyés en même temps (clics rapides) sont tous les deux enregistrés, l’un après l’autre.
- Un écran que le lecteur ne peut pas dessiner affiche un message au lieu de bloquer tout l’éditeur ; une miniature cassée n’empêche plus l’arbre de s’afficher.
- Un élément visible selon une variable supprimée depuis reste visible.
- Les cartes dont la carte parente a disparu (ou qui forment une boucle) remontent en haut de l’arbre au lieu de disparaître ; le haut de l’arbre passe à la ligne quand il a beaucoup de cartes.
- Une carte dont la maquette a été retirée de Figma l’indique (« Maquette absente ») et la retrouve si on la réimporte ; les changements de mise en page sur des blocs retirés ne sont plus listés.

### Sécurité
- Une page web ouverte dans le navigateur ne peut plus rien modifier dans ProtoLab (supprimer un projet, changer l’adresse du modèle IA ou le certificat de l’entreprise) : seules les actions venues de l’interface de ProtoLab sont acceptées.
- Un site ne peut plus lire les projets en faisant pointer son adresse vers cet ordinateur : ProtoLab ne répond qu’à 127.0.0.1 et localhost. Son interface ne peut plus être affichée dans une autre page.
- Une image SVG piégée ne peut plus exécuter de script ; un lien « javascript: » d’une maquette n’est plus repris ; un nom d’écran ne peut plus casser l’export HTML.
- Les archives .zip et les fichiers envoyés sont plafonnés (une archive faite pour saturer la mémoire est arrêtée).
- La clé API, l’URL du service et le nom du modèle refusent les retours à la ligne et caractères de contrôle.
- Versions minimales des dépendances relevées (FastAPI, python-multipart, cryptography). Voir `SECURITY.md`.

## [0.2.0] — 2026-12-10

Un éditeur dans l’esprit de Figma Make, mais fidèle à la maquette et avec le modèle de l’entreprise.

### Ajouté
- **Éditeur** : les écrans à gauche, l’aperçu au centre (Éditer / Tester), et à droite les onglets Propriétés, Chat, Interactions et Versions.
- **Chat** : on clique un élément et on décrit ce qu’il fait (lien, règles d’un champ, liste remplie par les données, texte lié, données fictives). Chaque demande montre ce qu’elle a changé et peut être annulée.
- **Propriétés** : les mêmes réglages avec des menus, sans le modèle IA (lien, état au clic, règles d’un champ, texte affiché, liste, visibilité). Menu « Mène à » ; un élément se relie aussi en le glissant sur un écran de la liste. Ctrl+Z (⌘Z) annule le dernier changement.
- **Fidélité à Figma** :
  - images des calques, défilement avec calques fixes et « sticky », carrousels ;
  - superpositions (« Open overlay ») et transitions (fondu, glissement) ;
  - composants interactifs (« changer pour » une variante au clic ou au survol), états repris des variantes de la bibliothèque (erreur, survol, focus, désactivé, coché) ;
  - textes à plusieurs styles ;
  - **comparaison à Figma** : superposition, différence, mesure de l’écart en pixels.
- **Comportements réalistes** :
  - listes avec recherche, filtres et tri ;
  - textes qui affichent un nombre ou un total ;
  - affichage conditionnel ;
  - bouton désactivé tant que le formulaire n’est pas valide ;
  - **profils de test** et **scénarios** (listes vides, chargement lent, service en panne).
- **Données fictives** importées d’un tableau (CSV) ou d’un JSON, ou générées par le chat.
- **Arborescence Mapline** : les écrans prévus, rapprochés des maquettes. Les écrans sans maquette, les modales manquantes et les maquettes hors arborescence sont signalés. Les liens de l’arborescence sont proposés et le contenu attendu de chaque écran est donné au chat. Les flows sont facultatifs et ajoutent le parcours avec ses conditions.
- **Vue d’ensemble** : miniatures rangées comme l’arborescence, liens câblés et à câbler, et trois outils :
  - « Prêt pour un test ? » : écrans inatteignables, boutons sans effet, formulaires sans règles…
  - « Tout rendre interactif » ;
  - « Proposer des rapprochements ».
- **Modèle qui lit les images** (option) : le chat reçoit une capture de l’écran, le modèle reconnaît les maquettes et décrit les écarts avec Figma ; « Tester la connexion » le vérifie.
- **Démarrage guidé** : les étapes jusqu’à une version prête pour le test.
- **Script d’export Figma** (`scripts/export_figma.py`, double-clic « Exporter depuis Figma ») : écrans, images et rendus en un fichier, par le proxy de l’entreprise.
- **Plusieurs exports Figma** par projet (un écran, plusieurs, une page) ; un export réimporté sous le même nom remplace l’ancien.
- **Design system et bibliothèque en plusieurs fichiers** (tokens, composants, .zip, dossier) ; les alias de tokens sont résolus d’un fichier à l’autre.
- **Mac** : lancement par double-clic (« Lancer ProtoLab.command »), guide README_MAC.md, clé API dans le trousseau.
- **Publication** : la fusion d’une PR qui change `VERSION` crée la release et y joint l’exe Windows.

### Modifié
- Les étapes Sources, Structure et Prototype laissent place à l’éditeur unique. Les projets existants gardent leur maquette.
- Vocabulaire sans jargon : « maquette » au lieu de « frame », « élément » au lieu de « calque ».
- Un composant dont le texte est le libellé d’un lien du flow y mène, plus seulement un bouton.

### Corrigé
- Un texte qui mène à un écran (« Annuler », « Mot de passe oublié ? ») est cliquable.
- Une rangée de champs ou de boutons n’est plus prise pour une liste de données.
- Exports réels de l’API Figma : la taille automatique des textes est respectée, les lignes sont à leur place.
- Quand le serveur ne répond plus, un message en français explique quoi faire, au lieu de « Failed to fetch ».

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
