# ProtoLab

ProtoLab transforme des écrans Figma en **prototype dynamique** pour les premiers tests utilisateurs, avant le développement, dans l’esprit de Figma Make mais avec une **IA locale** ou le **modèle IA de l’entreprise** :

1. on dépose le **JSON Figma** d’un écran, de plusieurs ou d’une page : les écrans s’affichent **tels quels**, sans IA ;
2. on **clique un élément** de l’aperçu et on **dit ce qu’il fait** à l’IA, sous l’écran : « ce bouton mène à Confirmation », « le montant est obligatoire, max 500 € », « remplis la liste avec les données » ;
3. on **teste**, on **fige** une version pour la session, on **exporte** un fichier HTML autonome.

Les **états des composants** (erreur, survol, focus, désactivé, coché) viennent des variantes de la bibliothèque du projet et du design system. Les **données fictives** viennent d’un tableau (CSV, JSON) ou sont générées par l’IA. Le document de contexte et les specs de SpecGen restent des sources facultatives qui aident le modèle.

ProtoLab fait partie de la suite lancée par Studio Dock (SpecGen, AuditErgo, DocAnalyser).

## Se repérer

Une seule barre, en haut. À gauche, le nom du projet ouvre le menu de l’app : tous les projets, paramètres, mode sombre (et le design system, depuis la liste des projets). Au centre, **Prototype** et **Tests**. À droite, Annuler, Rétablir, **Partager** (demander un avis, commentaires reçus, exports en HTML ou en projet React), **Essayer** (le prototype en plein écran, à partir de l’écran ouvert) et le menu **…** : données, composants et design system, fichiers importés, réglages du prototype, automatismes, interactions de l’écran, comparaison à la maquette, colonnes.

L’éditeur montre les écrans. Sous leur liste, **Relier les écrans** ouvre la carte des liens, avec **Prêt pour un test** ; le chiffre orange dit combien de points sont à corriger avant un test. Un projet Mapline, ou rangé en cartes, a aussi **Plan des écrans**, où se trouvent alors ces points. Les composants s’ouvrent depuis l’élément choisi (« Modifier partout où il est utilisé »), depuis « Gérer les composants » ou depuis le menu **…**. « ← Écrans » ramène à l’écran. Un projet venu du plugin Figma a aussi **Données et saisie** (menu **…**).

- **Automatismes** : ce que ProtoLab fait seul (champs, listes, recherche, fiche, panier, liens d’après le plan…) est expliqué et se désactive, à trois endroits. Dans le panneau de droite, « Automatique » donne une case et une raison par réaction de l’élément choisi. Dans le menu **…**, « Automatismes » donne une case par famille pour tout le prototype ; le nombre déplie les éléments concernés. Dans Essayer, « Pourquoi ? » explique ce qui vient de réagir. Désactivé, l’élément redevient comme dessiné dans Figma, dans les tests et les exports aussi. Le choix reste après un réimport et s’annule. Ce qui dépend d’une liste désactivée s’arrête avec elle.
- **Liens d’après le plan** : les boutons sans lien Figma sont reliés seuls. Un bouton au nom d’une carte enfant y mène ; « Retour », « Annuler », « Fermer » reviennent à la carte parente ou ferment la fenêtre ; « Valider », « Envoyer », « Enregistrer » mènent à la première carte enfant, sinon à la carte suivante. Un lien Figma ou choisi à la main reste prioritaire.
- **Actions en un clic** : dans le panneau de droite, un élément sélectionné reçoit son action d’un clic (aller à un écran, ouvrir une fenêtre, envoyer le formulaire, montrer une variante de l’écran, supprimer la ligne, revenir, afficher un message).
- **Annuler / Rétablir** : les flèches en haut à droite, ou Ctrl+Z et Ctrl+Maj+Z (⌘ sur Mac), reviennent sur les 40 derniers changements du projet. Supprimer un écran, un import, des images, une bibliothèque ou un composant React, ou en remplacer le code, s’annule aussi, par ces flèches ou par « Annuler » dans le message qui suit. L’import d’un fichier, lui, ne s’annule pas.
- **Retrouver sa place** : chaque écran, vue, test et participant a son adresse. Le bouton Retour du navigateur revient à l’endroit précédent, et recharger la page n’en fait pas sortir.
- **Taille de l’aperçu** : quand l’écran dépasse la place disponible, « Ajuster » le montre en entier et « 100 % » à sa taille réelle. « Masquer les colonnes » (menu **…**) laisse toute la place à l’écran.

## De Figma au prototype

1. Dans Figma, ouvrir le plugin Proto Export, sélectionner ses écrans (ou rien, pour toute la page) et cliquer **Exporter**.
2. Sur l’accueil de ProtoLab, déposer le fichier ou le dossier (ou **Essayer avec un exemple**, sans maquette). Chaque fichier est reconnu à son contenu : écrans, images, bibliothèque, projet Mapline, données. Un fichier `.fig` ou des images seules ne suffisent pas : il faut l’export des écrans.
3. Le projet s’ouvre dans l’éditeur. Un bandeau annonce les liens proposés : « Voir » les montre seuls sur la carte, « Tout accepter » les fait d’un coup.
4. **Relier les écrans** montre tous les écrans côte à côte et leurs liens, en flèches. On tire une flèche d’un élément jusqu’à un écran, ou on clique l’un puis l’autre ; le rond au départ d’une flèche la retire. En pointillé, ProtoLab propose où mènent les éléments sans lien : même nom qu’un écran, nom proche (« Réserver » → « Réservation confirmée »), écran suivant dans Figma pour « Valider » ou « Se connecter », détail pour les cartes d’une liste, retour. Rien de proposé n’est relié avant « Relier et essayer ». La vue se rouvre depuis la colonne des écrans.

5. Dans le prototype, un écran de détail montre l’élément cliqué dans la liste. Seuls changent les textes et les photos présents à la fois dans la liste et dans le détail : une information dessinée seulement dans le détail reste la même pour tous.

## Sur un téléphone

L’export HTML ouvert sur un téléphone remplit l’écran quand la maquette est au format téléphone (500 px de large au plus). Le menu du bas reste en place : ProtoLab le reconnaît à son nom (« Tab bar », « Menu », « Navigation ») ou à sa rangée de 3 à 6 entrées courtes, sans qu’il soit fixé dans Figma. Le trait gris au bord droit ouvre les réglages de l’essai et, sur Android, « Plein écran » masque la barre du navigateur (l’iPhone ne le permet pas). Vérifié sur un téléphone simulé, pas encore sur un vrai.

## Un prototype vivant

**Réglages du prototype** (menu **…**, en haut à droite de l’éditeur) règle le prototype entier :

- **Transition entre écrans** : instantané, fondu, glissement (les deux écrans bougent ensemble, « Retour » repart vers la droite) ou intelligente. L’animation intelligente fait glisser et redimensionner les calques qui portent le même nom sur les deux écrans, et l’élément cliqué (une carte de la liste) devient celui de l’écran suivant. Les noms génériques (« Frame 12 », « Rectangle ») sont ignorés : nommez vos calques dans Figma. Une transition Figma, ou choisie sur un lien (Au clic › Animation), reste prioritaire.
- **Chargement après un clic** : un bouton qui envoie un formulaire ou mène à un autre écran tourne un instant (0,4 à 2 s ; 3 s dans la situation « Chargement lent »). S’il a une variante « Chargement » dans les composants, elle s’affiche. Dans le scénario « Service en panne », l’écran passe après l’envoi à son état « erreur » s’il en a un dans le plan.
- **Variables** : oui/non, choix parmi des valeurs, ou nombre, avec leur valeur de départ (connecté, rôle, panier). Au clic › « Changer une variable » les modifie au clic (basculer, choisir une valeur, ajouter ou retirer 1), Plus de réglages › Visible affiche un élément selon elles. Pendant le test, le bouton Session, en bas à droite, permet de les changer à la main.

**Mobile et desktop** : sur une carte du plan, glissez la maquette de l’autre format dans « Autre format ». Les liens et comportements réglés sur l’écran valent pour les deux, d’après les noms de calques. En test, le format « Selon la fenêtre » choisit selon la fenêtre (desktop à partir de 768 px), ou on force mobile ou desktop.

**La mémoire du prototype.** En mode direct, sans rien régler :

- un texte de la maquette qui reprend la valeur d’exemple d’un champ (« Camille » dans « Bonjour Camille ») affiche ce qui a été tapé ;
- un bouton « Ajouter au panier » ou « Ajouter aux favoris » remplit la liste de l’écran « Panier » ou « Favoris », vide au départ. Les boutons + et –, « Retirer », le total, le nombre d’articles et la pastille du menu suivent ;
- un écran « Panier vide » ou « Connexion erreur » s’affiche à la place de « Panier » ou « Connexion » quand c’est le cas.

- une carte « Prochain rendez-vous » ou « Dernière commande » suit la liste : elle change quand on ajoute ou annule ; les textes comme « 3 résultats » comptent ce qui est affiché ;
- un champ « Rechercher », des puces « Tous · Pneumologie · Pédiatrie », un « Trier par » et les titres des colonnes agissent sur la liste de l’écran.

**Les règles.** Sélectionnez un bouton, puis « Ajouter une règle », écrite en français : « Si motif est Suivi et praticien est Dr Martin, alors aller à Confirmation, sinon afficher « Choisissez un autre motif » ». La suite possible est proposée sous la phrase. Une règle compare des champs, des données et des variables, calcule (« total = quantité × prix ») et dit où aller. Un texte peut aussi afficher un calcul (Plus de réglages › Affiche).

**Les gestes.** Sur un téléphone, tirer vers le bas actualise et balayer depuis le bord gauche revient en arrière (à désactiver dans « Automatismes »). Dans « Plus de réglages › Gestes », balayer un élément ou le garder appuyé peut supprimer sa ligne ou mener à un écran.

**Partager pour avis.** Dans **Partager**, « Demander un avis » télécharge un fichier HTML à envoyer. La personne l’essaie sans ProtoLab, touche un endroit pour le commenter, puis renvoie un petit fichier. Déposé dans **Partager** › Commentaires reçus, il montre chaque commentaire à sa place sur son écran. Rien ne passe par un serveur.

## Réimporter depuis Figma

Déposer un nouvel export d’écrans déjà importés ouvre « Que reprendre de Figma ? », où chaque changement se coche ou se laisse : écrans modifiés (textes changés, éléments ajoutés ou retirés, bouton renommé dont le lien est gardé), nouveaux écrans (ils iront dans le tiroir du plan, avec une suggestion de carte), écrans retirés (leur carte garde sa place), interactions gardées ou perdues. Si Figma change une propriété retouchée dans les composants, on choisit « Garder ma retouche » ou « Prendre Figma ». Rien n’est appliqué avant « Appliquer mes choix ». Un changement refusé est proposé décoché la fois suivante, et « Revenir aux maquettes d’avant le dernier import » (menu **…** › Fichiers importés › Maquettes Figma) échange les deux versions.

Un écran ou un élément redessiné dans Figma change d’identifiant : ProtoLab le reconnaît à son nom, à son texte et à sa place, et garde ses liens. Dans le doute, il ne relie rien et liste ce qui sera à refaire. Un écran à la fois redessiné et renommé compte comme un nouvel écran.

## Écrans libres

Un projet vide propose de créer le premier écran d’un clic : téléphone, tablette ou ordinateur. Ensuite, « + › Nouvel écran » (liste des écrans) en crée un à la taille choisie : iPhone, Android, tablette, ordinateur, ou en pixels. Avec un modèle IA connecté, une description facultative (« une liste de demandes avec un filtre ») le remplit de blocs, avec les composants du projet quand ils conviennent. Le modèle pose la mise en page ; les liens et les données se règlent ensuite.

Il se compose avec les blocs du panneau de droite, se range dans le plan, se relie, se teste et s’exporte comme une maquette. Un réimport Figma n’y touche pas.

## Composer sur l’écran

Les mêmes gestes valent pour un écran libre et pour un écran venu de Figma :

- **ajouter** : le panneau de droite montre les blocs tant que rien n’est sélectionné ; sinon, « + Ajouter à l’écran » les rouvre (texte, bouton, champ, case, image, groupe, ligne, espace, composants du design system, composants React). Un clic ajoute le bloc, ou on le glisse à sa place. Avec un modèle IA, on peut aussi décrire ce qu’il faut ajouter ;
- **écrire** : un double-clic sur un texte le change ;
- **déplacer** : un élément se glisse à sa nouvelle place ; au clavier, Alt et les flèches. Suppr retire un bloc et masque un calque Figma ;
- **relier** : « Relier à un écran », à côté de l’élément sélectionné (sauf un champ, où l’on écrit) : un clic montre les écrans dans la bande du bas ; on peut aussi tirer la flèche jusqu’à un écran, dans cette bande ou dans la liste de gauche. « Nouvel écran » en crée un et le relie.

Ce qui est ajouté ou changé dans un écran Figma reste après un réimport : un bloc tient à ses voisins, et va en bas de l’écran s’ils ont disparu. « Revenir à Figma » retire tout.

## Composants React

**Une fois pour tous les projets** : dans **Design system**, déposez plusieurs fichiers à la fois ou un dossier, avec ceux que vos composants utilisent (`.css`, `.ts`, `.json`) ; la bibliothèque Figma et les couleurs vont dans la même zone. Vous pouvez compléter plus tard : ce qui manque est listé, et un fichier ajouté seul, sans son dossier, est retrouvé par son nom s’il n’y en a qu’un. Leurs composants apparaissent dans la liste **Composants** et parmi les blocs de chaque projet, avec la mention « Design system ». Relier l’un d’eux à un composant Figma vaut dans tous les projets où ce composant Figma est utilisé ; « Garder les calques Figma dans ce projet » fait exception. Leur code et leur style restent séparés de ceux du projet, même si des fichiers portent le même nom. Les modifier ou les retirer touche tous les projets et ne passe pas par « Annuler » ; les versions figées gardent leur code. Pour un composant propre à un seul projet, suivez ce qui suit.

Dans **Composants**, « Ajouter » importe vos fichiers (`.tsx`, `.jsx`, `.ts`, `.js`, `.css`, ou un dossier) ou ouvre l’éditeur pour écrire un composant. Les propriétés sont lues dans les types du code ; on peut en ajouter à la main.

Avec un modèle IA, décrivez ce que le composant doit faire (« un curseur qui recalcule la mensualité »), ou ce qu’il faut changer dans un composant existant (**Modifier**). ProtoLab refuse un code sans composant exporté, qui utilise un paquet absent, qui renomme le composant ou qui ne change rien, et le redemande une fois. L’aperçu se manipule ; « Revenir au code d’avant » reprend la version précédente tant que l’éditeur est ouvert. « Enregistrer » remplace l’ancien code, sans annulation possible. Le code du composant, et des fichiers qu’il importe, est envoyé au modèle configuré.

Pour partir d’un composant Figma, choisissez-le, puis **React › Convertir en React**. Son code est écrit sans IA, d’après ses calques : styles, textes et variantes deviennent des propriétés, un champ reste saisissable, la variante de survol est reprise. Les images et les variables Figma ne le sont pas, et une retouche faite sur une seule instance se perd une fois le composant relié.

Chaque composant Figma peut ensuite être relié à un composant React : choisissez-le dans la liste, puis **React** en haut à droite (**Apparence** règle ses calques Figma). ProtoLab propose une correspondance d’après les noms et les valeurs (« Type = Primary » → `variant="primary"`, texte du calque → `children`) ; rien n’est relié avant « Relier ». Le composant React prend alors la place des calques, à sa propre hauteur, dans l’éditeur, les tests et l’export.

Limites :

- React 18 est fourni, avec `clsx` et `classnames`. Pour un composant qui utilise un autre paquet npm, importez une version construite (bundle) qui le contient ; Tailwind et Sass doivent être compilés en `.css` ;
- chaque composant tourne dans un cadre isolé, sans réseau : un menu qui s’ouvre hors du composant est coupé au bord du cadre ;
- le chat avec vision et la comparaison à la maquette ne voient pas le contenu de ces cadres.

## Tests utilisateurs

Le participant n’a pas besoin de ProtoLab : il reçoit un fichier, l’ouvre dans son navigateur et renvoie ses résultats.

1. **Écrire la consigne** (« Que doit faire le participant ? »), puis **Télécharger le test à envoyer**. Le même fichier sert pour tous les participants. « Voir le test » le montre sans rien enregistrer.
2. **Le participant** ouvre le fichier sur un ordinateur ou un téléphone (vérifié sur un téléphone simulé seulement), lit la consigne, utilise le prototype, dit ce qui l’a gêné, puis télécharge un petit fichier de résultats qu’il renvoie. S’il ferme la page en cours de test, il reprend à la même tâche.
3. **Déposer les fichiers reçus** dans l’onglet : qui a réussi, là où ça coince (échecs, clics sans effet, saisies refusées, commentaires), et le détail de chaque participant, où l’on ajoute ses notes et où l’on corrige un résultat. Export CSV dans « Chiffres détaillés et export ».

Une tâche est réussie quand le participant arrive sur l’écran choisi dans « Plus de réglages » ; sans écran choisi, c’est lui qui dit avoir terminé. On y règle aussi l’écran de départ, le chemin attendu, le profil et la situation. Un projet Mapline donne des tests tout prêts, « Partir de » l’un de ses flows : il reste à écrire les consignes.

ProtoLab garde une copie du prototype à chaque envoi s’il a changé, et prévient dans les résultats quand les participants n’ont pas tous vu la même version. Rien ne part sur Internet : le fichier du participant enregistre les écrans vus et les clics dans son navigateur, jamais ce qui est tapé. Un fichier de résultats est vérifié avant d’être lu, et n’est compté qu’une fois.

## Mise en page dans ProtoLab

Dans le panneau de droite, un élément sélectionné peut être monté, descendu, masqué ou dupliqué, pour essayer une variante sans repasser par Figma. Un bloc masqué disparaît en test et reste visible en pâle dans l’éditeur pour être réaffiché. Les changements d’un écran sont listés, avec « Revenir à Figma ». Ils sont attachés aux calques Figma et tiennent après un réimport.

## Le plan du prototype

Dans le **plan des écrans** (« Plan des écrans », sous la liste des écrans), chaque carte est un écran du parcours, et l’on y range les maquettes Figma.

- **Créer le plan** : « Créer le plan », depuis l’arborescence Mapline (une carte par écran prévu, avec ses fenêtres et messages), avec une carte par maquette (« Panier – vide » devient un état de « Panier »), ou vide pour créer les cartes à la main.
- **Ranger les maquettes** : glisser une maquette du tiroir de droite sur une carte. Sur une carte vide, elle devient l’écran ; sur une carte qui a déjà son écran, un **état** (liste vide, erreur, filtre ouvert…). On peut aussi cliquer la maquette puis « Déposer ici ». Les maquettes du même nom que la carte sont rangées d’office ; les autres sont proposées (« Ranger selon les suggestions »).
- **Cartes** : renommer (clic sur le nom), ajouter une carte enfant, en faire un écran global (menu, compte…), une fenêtre ou un message, la déplacer en la glissant sur une autre carte, la supprimer (ses enfants remontent, ses maquettes retournent au tiroir).
- **Liens** : chaque carte mène à ses enfants, et tous les écrans aux écrans globaux ; les parcours Mapline choisis s’ajoutent.
- **États et situations** : un état nommé « vide », « erreur » ou « chargement » est montré en test dans la situation correspondante, à la place de l’écran.

Un nouvel import Mapline ajoute les nouvelles cartes sans déranger les maquettes rangées ni les cartes créées à la main.

## Les composants

**Composants** liste les composants Figma utilisés dans les écrans, puis les composants React du projet. Chaque réglage vaut pour toutes les instances. L’aperçu d’un état et son apparence courante sont visibles d’emblée ; « Essayer » rend l’aperçu interactif. Le type, l’animation, les états ajoutés, les variantes et les écarts avec Figma sont sous **Plus de réglages**.

- **Type** : détecté (bouton, champ, case à cocher, interrupteur, onglet, filtre, carte, personnalisé, statique), modifiable. Il donne la liste des états.
- **États** : pour chacun, la variante du jeu de composants est trouvée par son nom (« State=Hover ») ou choisie dans la liste. « + État » ajoute un état personnalisé qui s’active au clic (et se désactive au clic suivant) ou au survol.
- **Animation** : aucune, douce, ou dynamique (léger rebond, enfoncement à l’appui). Les calques de même nom passent d’une variante à l’autre en douceur.
- **Apparence** : pour un état et un calque, changer le fond, la couleur du texte, la bordure, l’arrondi, les marges, l’espacement, la taille et la graisse du texte, l’opacité, l’ombre. L’apparence du repos vaut pour tous les états. Utile pour un ajustement sans réimporter Figma.
- **Écarts avec Figma** : chaque retouche est listée (« Repos · Button · Arrondi : 6px → 22px ») ; « Liste à reporter dans Figma » la copie, « Revenir à Figma » retire les retouches et les variantes choisies à la main.
- Les états d’une molécule pilotent ceux des composants qu’elle contient ; un composant intérieur garde ses propres réglages.

Sans bibliothèque importée, un composant n’a qu’une variante : on règle alors l’apparence de ses états.

**Régler un composant d’avance** : les composants des bibliothèques importées (design system, dans la même vue, ou bibliothèque du projet) qui ne sont encore dans aucun écran sont listés sous « Pas encore utilisés ». On peut les régler tout de suite, même dans un projet sans maquette. Dès qu’un écran importé contient une instance de ce composant, il est reconnu par sa clé Figma et ses réglages s’appliquent, sans rien refaire.

Pour ajouter un nouveau composant : exportez la bibliothèque qui le contient (pour ses variantes), importez-la, puis placez-le dans un écran Figma et réimportez cet écran.

## L’éditeur

| Zone | Contenu |
|---|---|
| Gauche | Les écrans (en masquer un, et en chercher un à partir de 10 écrans) ; un écran gris n’a pas encore de maquette. **+** ajoute un écran vide, ou importe des fichiers reconnus à leur contenu : maquettes Figma, projet Mapline, données, images, polices, bibliothèque, document de contexte, specs. On peut aussi les déposer sur la colonne. En bas, **Relier les écrans** et, s’il y en a un, **Plan des écrans** |
| Centre | L’écran, fidèle à la maquette : un clic sélectionne l’élément, un clic à côté désélectionne (au clavier : flèches, Entrée, Échap). En dessous, la ligne **Demander une modification à l’IA** porte sur l’élément sélectionné, sinon sur l’écran entier ; chaque demande montre ce qu’elle a changé, avec « Annuler » |
| Droite | Les blocs à ajouter ou, dès qu’un élément est sélectionné, ses réglages. **Interactions de l’écran** (menu **…**) y montre les liens prévus, reliés ou non, et tout ce que fait l’écran : un clic sélectionne l’élément, la croix le retire |

**Réglages d’un élément** : régler sans passer par l’IA. D’abord l’essentiel : le texte, l’aspect, ce qui se passe au clic, le type d’un champ, les données d’une liste. Sous **Plus de réglages** :

- ce qu’affiche un texte (champ de l’élément choisi, nombre, total) ;
- quand l’élément est visible (profils, condition sur une donnée ou une variable) ;
- les variables et les conditions d’une action.

Chaque réglage est vérifié, s’inscrit dans l’historique des demandes et s’annule comme une demande.

**Taper dans un champ** : ProtoLab reconnaît un champ au nom de son calque (« Input », « Champ », « Recherche »…) ou à son apparence : un cadre sous un libellé (« Adresse e-mail »), ou qui contient un exemple (« Rechercher un praticien… », « nom@exemple.fr », « •••• »). Un cadre cliquable reste un bouton. Pour tout autre cadre, rectangle ou texte, sélectionnez-le et cochez **Champ à remplir** : on tape dedans dans Essayer, dans les tests et dans les exports. Le texte de la maquette sert d’exemple tant que rien n’est saisi. Décochez la case si ProtoLab a pris un simple cadre pour un champ. Le réglage reste après un réimport Figma. Un champ placé dans une liste reliée aux données ne se remplit pas.

**Annuler** : Ctrl+Z (⌘Z sur Mac) annule le dernier changement de l’écran, hors d’un champ de saisie.

**Plan des écrans** : tous les écrans en miniatures fidèles, rangés comme l’arborescence Mapline (sinon par module). Chaque écran montre où il mène (liens faits en plein, liens prévus à relier en pointillé), les fenêtres et messages prévus qui manquent, et « Aucun lien n’y mène encore ». Un écran sans maquette se rattache à une frame d’un clic ; un rapprochement par le nom incertain est à confirmer ; une maquette hors arborescence se rattache à un écran prévu ou se masque. Un clic sur une miniature ouvre l’écran. Deux outils en haut :

- **Prêt pour un test ?** liste ce qui risque de gêner un participant, chaque point avec « Corriger » :
  - les écrans qu’aucun parcours n’atteint ;
  - les boutons sans effet ;
  - les écrans sans sortie ;
  - les formulaires sans règles ;
  - les listes figées ;
  - les écrans sans maquette ;
  - les images manquantes.
- **Tout rendre interactif** fait passer le modèle sur chaque écran, ou seulement sur ceux qui n’ont encore rien. Chaque écran garde sa demande dans son historique, annulable.

## Exporter un projet React

**Partager › Exporter le projet React** : un ZIP avec un projet Vite qui se lance seul (`npm install`, puis `npm run dev`, avec Node.js).

- `src/screens` : un fichier par écran, en JSX lisible, ses styles à côté ;
- `src/components` : vos composants React, tels que vous les avez importés ;
- `src/data.ts` : les données fictives ; `src/theme.css` : les couleurs et la police ;
- `src/proto` : un petit moteur (navigation, fenêtres, formulaires, listes, variables), à remplacer par un routeur et des services pour en faire une vraie application.

Ne sont pas repris : les animations, les états dessinés dans Figma (survol, focus, erreur, chargement), les interactions Figma au survol, au glissement et au clavier, les variables Figma, le glisser-déposer des listes, le second format d’un écran et les scénarios de test. Le README du projet le rappelle.

Pas encore dans le projet React : le panier qui se remplit, les tableaux, la recherche et le tri, les règles, les calculs et les gestes. L’export HTML les a.

## Ce qui passe par le modèle IA

Seulement des demandes courtes, qui renvoient du JSON vérifié. Le modèle reçoit le plan de l’écran (calques, textes, composants), jamais une image : un modèle sans vision convient.

| Étape | Sans IA | Avec le modèle |
|---|---|---|
| Écrans | Frames Figma converties (auto-layout → flexbox) | — |
| États des composants | Variantes de la bibliothèque | — |
| Données fictives | Tableau CSV ou JSON | « génère 15 demandes réalistes » |
| Liens, règles des champs, listes, textes liés | Liens Figma s’il y en a | Le chat, élément par élément ou pour tout l’écran |
| Blocs d’un écran | La palette | « une liste de demandes avec un filtre » |
| Structure du parcours (facultatif) | Diagramme Mermaid du contexte | — |

Toute proposition qui ne correspond pas à l’écran (calque, écran, champ inconnus) est écartée et signalée. Une demande ambiguë ne change rien : le modèle pose une question. Sans connexion au modèle, tout fonctionne sauf le chat et la création d’écrans à partir d’une description.

## Modèle qui lit les images (facultatif)

Avec un modèle multimodal (vision), cochez **Le modèle lit les images** dans Paramètres → Options avancées (ou `CUSTOM_VISION=1` dans le `.env`). « Tester la connexion » vérifie alors qu’il lit bien une image. Ensuite :

- chaque demande du chat part avec une capture de l’écran tel qu’il s’affiche, l’élément sélectionné entouré : le modèle comprend « le bouton vert en bas » ou « la troisième carte » ;
- dans la vue Plan des écrans, **Proposer des rapprochements** montre au modèle les maquettes hors structure (12 au plus) et lui demande à quel écran prévu chacune correspond. Les propositions sont à accepter une par une. Sans vision, le bouton marche aussi, sur les textes des maquettes.

Les captures sont faites dans le navigateur et envoyées seulement au service du modèle configuré. Sans l’option, rien ne change : le modèle ne reçoit que du texte.

## Préparer les sources

### États des composants

Pour qu’un champ en erreur ressemble à votre variante « Error », exportez la bibliothèque (pages des composants) avec le script et importez-la (bibliothèque du projet, ou design system global). ProtoLab remplace alors l’instance par la variante voulue en gardant ses textes, d’après le nom des calques, comme Figma :

| Situation | Variante cherchée (propriété « State », « Etat »…) |
|---|---|
| Survol | Hover, Survol |
| Champ actif | Focus, Focused |
| Champ invalide | Error, Erreur, Invalid |
| Bouton indisponible | Disabled, Désactivé |
| Case cochée | Checked=True, On, Oui |

Un texte de la variante nommé « Helper text », « Message », « Erreur »… affiche le message d’erreur. Sans variante, ProtoLab affiche un état générique aux couleurs des tokens.

### Comportements réalistes

À demander au chat, l’élément sélectionné :

- **listes** : « le champ Rechercher filtre la liste », « la puce En attente filtre les demandes en attente » (un clic active ou désactive le filtre), « trie par montant décroissant » ;
- **compteurs et totaux** : « ce texte affiche le nombre de demandes validées », « le total des montants » ;
- **affichage conditionnel** : « le badge Urgent n’apparaît que si la priorité est Haute », « ce bouton n’est visible que pour le manager ». En mode Éditer, un élément masqué reste visible en transparence ;
- **profils de test** (onglet Tests, « Plus de réglages ») : chaque profil peut commencer sur son propre écran ; on choisit le profil en mode Essayer, dans « Options de l’essai » en plein écran, ou dans l’adresse d’un export (`?profil=manager`) ;
- **situations** (mode Essayer, « Options de l’essai », ou `?scenario=` dans l’adresse d’un export) :
  - « Comme prévu » ;
  - « Listes vides » (`empty`) ;
  - « Chargement lent » (`loading`) : chaque écran affiche d’abord un squelette ;
  - « Service en panne » (`error`) : les listes affichent une erreur et les envois échouent avec un message.

Un texte relié par Figma ou par le chat (« Mot de passe oublié ? », « Annuler ») est cliquable comme un bouton.

### Données fictives

Un fichier par objet : `demandes.csv` (séparateur `;` ou `,`, une ligne par élément) ou `demandes.json` (liste d’objets) ; un JSON `{"demandes": [...], "clients": [...]}` en donne plusieurs. Le type des colonnes (nombre, date, oui/non, e-mail, texte) est deviné.

### Arborescence Mapline

Déposez le fichier `.mapline` du projet. Seules ses arborescences (sitemaps) et ses flows sont lus ; s’il a plusieurs arborescences, on choisit laquelle. Elle remplace le diagramme du document de contexte pour la structure :

- chaque boîte est un écran prévu, rapproché d’une frame Figma par son nom ; sans frame, il devient un écran simple (son nom, son contenu attendu, ses liens) et la vue Plan des écrans le signale ;
- un écran mène à ses enfants, et un « autre chemin » (le trait pointillé de Mapline) à l’écran visé ; un élément de la maquette (bouton, composant) dont le texte est le nom de l’écran visé y mène d’office ;
- les écrans globaux sont accessibles depuis tous les écrans ;
- les fenêtres et messages d’un écran sont attendus comme frames : présents dans la maquette, ils deviennent des écrans ; sinon, ils sont listés comme manquants ;
- le contenu attendu d’un écran (sa note) est donné au modèle avec chaque demande du chat ;
- le statut (existant, à faire, à refaire) s’affiche sur la carte de l’écran.

Les flows sont facultatifs : cochez ceux à utiliser. Leurs flèches entre cartes liées à des écrans ajoutent le parcours ; un choix (« Montant > 500 € ? ») devient une condition, une activité sans écran une étape du système.

### Document de contexte (SpecGen)

Le premier bloc ` ```mermaid ` de type `flowchart` placé sous un titre « Structure », « Arborescence », « Flow » ou « Parcours » donne la structure (sinon, le plus grand flowchart). Convention :

```mermaid
flowchart TD
  debut((Début)) --> ecran_connexion[Connexion]
  subgraph demandes [Demandes]
    ecran_nouvelle[Nouvelle demande] -->|Envoyer| verif{Montant > 500 € ?}
    verif -- Oui --> notif(Notification du manager) --> ecran_confirmation[Confirmation]
    verif -- Non --> ecran_confirmation
  end
```

- rectangle `[…]` : un **écran** ; losange `{…}` : une **décision** ; arrondi `(…)` : une **action système** ; cercle `((…))` : début ou fin ;
- `subgraph` : un **module** ;
- des **identifiants stables** (`ecran_nouvelle` plutôt que `A`) : les réglages faits dans ProtoLab restent attachés à l’écran quand le contexte est régénéré ;
- `class x,y screen` (ou `:::screen`, `decision`, `action`) force le type d’un nœud.

Un bouton de la maquette sans lien Figma dont le texte est le libellé d’une flèche (« Envoyer ») mène là où le flow l’indique.

### Maquette Figma

Exporter avec le script habituel (proxy de l’entreprise), un écran à la fois ou une page entière ; un export réimporté sous le même nom remplace l’ancien :

- `GET /v1/files/:key` ou `GET /v1/files/:key/nodes?ids=<page>` ; un node seul est accepté aussi ;
- ajouter `geometry=paths` pour récupérer le tracé des icônes ;
- une **page dédiée aux écrans finaux** (nommée par exemple « Prototype ») : elle est choisie par défaut ;
- des **noms de frames proches des écrans du diagramme** (« 01 - Connexion » ↔ `Connexion`) : le rattachement est automatique.

Les zones sans auto-layout sont affichées à taille fixe et signalées à l’import. Les images sont remplacées par un emplacement gris (le JSON ne contient que leurs références).

### Mode direct : de Figma au prototype testable

Un projet alimenté par le plugin Figma (son export « JSON de l’API Figma ») est en **mode direct** : l’import est un prototype prêt à tester, haute fidélité, sans passer par le plan ni les composants.

**Rien à préparer dans Figma** : ProtoLab repère seul les champs (par leur libellé), les boutons qui valident et les listes (des éléments identiques qui ne diffèrent que par leurs textes). Le reste se règle dans ProtoLab : renommer les données et leurs colonnes dans « Données et saisie », réafficher une saisie (« Bonjour Marie ») en cliquant sur le texte, Propriétés › Affiche › Ce qui a été saisi. Les noms de calques `{{…}}` ci-dessous restent possibles, pour qui préfère, mais ne sont jamais nécessaires.

- **Toutes les interactions du prototype Figma** : clic, survol et appui (« tant que »), pointeur qui entre ou sort, après un délai, touche du clavier ; plusieurs actions par interaction, dans l’ordre. Aller à un écran, ouvrir, échanger ou fermer un overlay, revenir, défiler jusqu’à un calque, changer de variante, ouvrir un lien web. Les transitions gardent leur durée et leur courbe (ease-out, ressorts…) ; l’**animation intelligente** joue aussi quand un composant change de variante.
- **Saisie réelle** : chaque champ prend le nom et la règle de son libellé (« E-mail * » : e-mail obligatoire ; « Montant » : nombre ; « Date de naissance » : date). Ce qui est saisi est retenu pour la suite du parcours : un texte `{{nom}}` l’affiche, un champ du même nom sur un autre écran est prérempli.
- **Validation** : un bouton « Valider », « Envoyer », « Se connecter »… vérifie les champs avant de suivre son lien Figma, et affiche l’état « erreur » du composant (ou un message).
- **Données** : un conteneur `{{commandes[]}}` est une liste répétée pour chaque élément ; ses textes `{{montant}}` sont les champs ; un texte `{{client.nom}}` affiche une donnée. Les valeurs de la maquette sont le jeu de données de départ. Un formulaire dont les champs sont ceux d’une liste de l’écran suivant **ajoute un élément** à cette liste.
- **Données et saisie** (étape du parcours) : ce qui a été lu dans Figma, écran par écran ; le jeu de données, à garder, **générer avec l’IA** (à partir des valeurs de la maquette et du document de contexte) ou importer. « Revenir aux valeurs de la maquette » annule une génération.

- **Lignes dessinées une par une** : dans une vraie maquette, chaque ligne a souvent ses propres calques et ses propres liens. ProtoLab en fait aussi un tableau (« Pneumologie · Bâtiment A » donne deux colonnes), à modifier dans « Données et saisie ». Une ligne ajoutée prend le dessin de celle qui lui ressemble le plus. Une ligne dont les textes sont des variables Figma (« Nouvelle réservation ») se répète pour chaque élément créé pendant l’essai. Limites : ces tableaux ne sont pas repris par l’export React, et un détail qui n’est pas dans le tableau reste celui de la maquette.
- **D’une visite à l’autre** : le prototype garde ses données sur l’appareil, jusqu’à « Réinitialiser » ; pas dans un test utilisateur, où chaque participant part de zéro. Modifier la maquette ou ses données le fait repartir du début.
- **Listes riches** : des éléments qui diffèrent aussi par une photo, une icône, une couleur ou une variante (badge « Validé » vert, « En attente » orange) restent fidèles : chaque donnée montre ceux de l’élément de la maquette qui lui ressemble le plus.
- **Glisser et carrousels** : l’interaction « glisser » de Figma est un vrai geste (swipe) ; une rangée qui défile horizontalement s’aimante, et se glisse aussi à la souris.
- **Ce qu’un clic retient** : un créneau qui range « 09:00 » dans une variable Figma le montre dans le panneau de droite (« Ce choix retient »), où chaque valeur se change, avec les écrans qui l’affichent. Sur l’écran, son étiquette le dit aussi (« Vers « Confirmation », avec Jour et Heure »). Le texte qui l’affiche dit d’où il vient, et son étiquette y mène. Changer le texte du créneau change aussi ce qu’il retient, et choisir un autre écran « Au clic » garde les valeurs retenues. Un nouvel import garde ces changements. Les valeurs oui / non et les calculs restent à régler dans Figma.
- **Variables et conditions Figma** : « définir la variable », « si / sinon », changement de mode (clair / sombre) ; textes, visibilité et couleurs liés à des variables. Le plugin envoie les variables utilisées.
- **Glisser-déposer dans les listes** : réordonner les éléments d’une liste, ou déplacer une carte d’une colonne à l’autre (kanban). À la souris comme au doigt (appui long, puis glisser ; un balayage rapide fait toujours défiler). Actif d’office quand l’élément a une poignée (calque « drag », « grip »…) ou quand plusieurs colonnes ont les mêmes cartes ; sinon, une case dans Propriétés › Liste.
- **Vrais contrôles** : liste déroulante (ses choix se règlent dans Propriétés, ou viennent d’une colonne de données du même nom), curseur, zone « Joindre un fichier » qui ouvre le sélecteur et affiche le nom du fichier, œil pour afficher le mot de passe (celui de la maquette, ou ajouté s’il n’y en a pas).

Ce qui est réglé dans ProtoLab (Propriétés, chat) passe avant ce qui est lu dans Figma. Le mode direct se coupe dans « Données et saisie », « Lire les champs, les boutons et les listes dans Figma » : les projets importés autrement gardent le fonctionnement habituel (seuls les calques `{{…}}` y comptent).

### Exporter depuis Figma avec le plugin (le plus simple)

Le plugin Figma **Proto Export** (dossier [`figma-plugin/`](figma-plugin/README.md)) exporte les écrans depuis Figma, sans jeton Figma ni proxy. Il n’accède à aucun réseau : il enregistre des fichiers, que l’on importe ensuite dans ProtoLab. Il est publiable sur la communauté Figma.

1. Dans Figma : **Plugins › Proto Export** (ou, en développement, **Plugins › Development › Import plugin from manifest…**, puis `figma-plugin/manifest.json`).
2. Sélectionner des écrans (ou rien, pour toute la page), puis **Exporter**. Les autres formats et la bibliothèque sont sous **Options**. Le plugin suit les liens de prototype pour ajouter les écrans reliés, et joint la géométrie des icônes, les variables, les images et les rendus des écrans.
3. Dans ProtoLab, importer ce fichier comme un export Figma. Chaque écran devient un export à part : renvoyer un écran remplace seulement celui-là. Le premier export du plugin met le projet en **mode direct**.

Sous **Options**, l’onglet **Bibliothèque** du plugin exporte un ZIP : les composants (avec leurs variantes) et les variables du fichier, lues directement dans Figma (sans l’offre Enterprise). L’importer dans **Design system** ou dans la bibliothèque d’un projet.

### Exporter depuis Figma (script fourni)

`scripts/export_figma.py` produit un seul fichier à déposer dans ProtoLab : les écrans (avec les icônes), les images des calques et le rendu de chaque écran pour la comparaison. Il marche avec Python 3.9 ou plus, sans rien à installer, et passe par le proxy de l’entreprise.

1. **Jeton Figma** : Figma → Paramètres → Security → *Personal access tokens*, avec la lecture des fichiers. Ensuite, `setx FIGMA_TOKEN "figd_…"` sur Windows (rouvrir l’invite de commandes), ou `export FIGMA_TOKEN="figd_…"` sur Mac. Sinon, le script le demande à chaque fois.
2. **Connexion à Figma** : sous Windows, le script passe par **curl.exe** (fourni avec Windows 10 et 11), comme un script qui marche déjà avec curl. Il prend le proxy de Windows avec l’authentification de ta session (sans mot de passe à donner) et les certificats de Windows. Sur Mac, il passe par Python. Pour régler autre chose, copie `export_figma.exemple.json` en `export_figma.json`, à côté du script :
   ```json
   {
     "transport": "curl",
     "proxy": "http://proxy.entreprise.fr:8080",
     "curl_options": ["--proxy-ntlm", "--ssl-no-revoke"],
     "ca": "",
     "dossier": "C:\\Users\\moi\\Exports Figma"
   }
   ```
   - `proxy` : à remplir seulement si Windows passe par un fichier de configuration automatique (PAC). Sinon, le proxy de Windows est repris.
   - `curl_options` : les options de ton ancienne commande curl, si elle en utilisait (`--proxy-ntlm`, `--proxy-negotiate`, `--ssl-no-revoke`…). Sans option, curl négocie seul l’authentification avec ta session Windows.
   - `transport` : `"python"` pour se passer de curl ; `--curl` / `--python` en ligne de commande.
   - `ca` : le certificat de l’entreprise, si l’erreur « Certificat refusé » apparaît.
3. **Vérifier** : `python export_figma.py --test` affiche « Connexion à Figma réussie ».
4. **Exporter** : double-clic sur « Exporter depuis Figma.bat » (Windows) ou « Exporter depuis Figma.command » (Mac), puis coller le lien. Ou en ligne de commande :
   ```bash
   python export_figma.py "https://www.figma.com/design/AbC123/Portail?node-id=12-345"   # un écran ou une section
   python export_figma.py "https://www.figma.com/design/AbC123/Portail" --page "Prototype" # une page entière
   python export_figma.py "https://www.figma.com/design/AbC123/Portail" --pages            # lister les pages
   python export_figma.py "https://www.figma.com/design/XyZ789/Bibliotheque" --bibliotheque --variables
   ```
   Options : `--sans-images`, `--sans-rendus`, `--echelle 2` (rendus plus nets), `--sortie fichier.json`, `--delai 300`.

### Images et rendus Figma

L’API Figma ne met pas les images dans le JSON des écrans. Deux façons de les donner à ProtoLab :

- **des fichiers**, à déposer dans « Images » (un par un, un dossier ou un .zip) :
  - une image de calque, nommée d’après sa référence Figma (`imageRef`) : `3f2a…9c.png`. Votre script les obtient avec `GET /v1/files/:key/images` (une adresse par référence), puis les télécharge ;
  - le rendu d’une frame, nommé d’après son id (`1-2.png` ou `1_2.png` pour la frame `1:2`) ou son nom (`Connexion.png`). Votre script l’obtient avec `GET /v1/images/:key?ids=1:2,1:3&format=png&scale=2`. Il sert à **comparer** le prototype à la maquette ;
- **dans le JSON de l’export**, ajoutés par le script : `"images": {"<imageRef>": "data:image/png;base64,…"}` et `"renders": {"1:2": "data:image/png;base64,…"}`.

Les images vont dans l’export HTML ; les rendus restent dans ProtoLab.

### Fidélité au prototype Figma

Repris de la maquette, sans rien à refaire :

- **défilement** : une frame qui défile dans Figma défile dans son cadre ; les calques fixes (en-tête, barre d’onglets) restent en place, les calques « sticky » collent en haut ; un carrousel horizontal défile ;
- **superpositions** : un lien « Open overlay » ouvre l’écran par-dessus, à la position et avec le fond réglés dans Figma ; un clic à côté le ferme si Figma le prévoit. Les fenêtres et messages Mapline s’ouvrent aussi par-dessus ;
- **transitions** : fondu, glissement depuis un côté, avec le mouvement des deux écrans (Move, Push, Slide, In et Out) ; Smart animate devient un fondu ;
- **composants interactifs** : « au clic / au survol, changer pour » une autre variante (accordéon, interrupteur, onglet) marche dans le prototype. Ces interactions sont lues dans la maquette et dans la bibliothèque (réimportez la bibliothèque pour les obtenir). Le chat peut aussi en créer : « ce bloc s’ouvre et se ferme au clic » ;
- **textes à plusieurs styles** : un mot en gras, un lien souligné ;
- **comparer** (menu « … », « Comparer à Figma ») : tous les écrans à côté de leur image Figma, les plus différents d’abord, avec les calques concernés. Un clic ouvre l’écran : superposition avec transparence, mode différence, ou mesure de l’écart (part des pixels qui diffèrent, affichés en rouge). Avec un modèle qui lit les images, « Décrire les écarts » les liste par importance.

### Bibliothèques

Un seul champ d’import, autant de fichiers qu’il faut (un par un, en .zip ou un dossier entier) ; le type de chaque fichier est reconnu au contenu :

- JSON d’un fichier de bibliothèque Figma (composants, variantes, styles de couleur) ;
- variables d’un fichier (`GET /v1/files/:key/variables/local`, offres Enterprise) ;
- fichiers de design tokens (format W3C ou Tokens Studio), par exemple les foundations et un fichier par composant.

Les alias (`"{color.brand.primary}"`) sont résolus d’un fichier à l’autre, et de la bibliothèque projet vers le design system global ; ceux qui ne mènent à aucun token sont signalés. Un fichier réimporté sous le même nom remplace l’ancien ; un composant ou un token présent dans plusieurs fichiers vient du plus récent.

Le **design system global** s’importe une fois (menu **…** › Composants et design system, ou « Design system » depuis la liste des projets) et sert à tous les projets ; chaque projet ajoute sa bibliothèque. Les composants sont retrouvés par leur clé Figma ; les tokens donnent les couleurs des écrans sans maquette et des messages d’erreur.

## Installation et lancement

Prérequis : Python 3.11+, Node.js 20+.

```bash
python -m venv .venv && source .venv/bin/activate   # Windows : install_windows.bat
pip install -r requirements-dev.txt
cd frontend && npm ci && npm run build && cd ..
python backend/launcher.py                          # http://127.0.0.1:8030
```

Sous Windows : `install_windows.bat`, puis `start_app.bat`. L’exe se fabrique avec `build_exe.bat` (ou par la release GitHub).

Sur Mac : télécharger `ProtoLab.app` (Intel ou Apple, macOS 12 ou plus récent) sur la page des releases ; ou, depuis le code source, `./install_mac.sh` puis `./start_app_mac.sh`. Pas à pas : [README_MAC.md](README_MAC.md). L’app Mac se fabrique avec `pyinstaller ProtoLab.spec && scripts/build_mac_app.sh` (ou par la release GitHub).

Développement de l’interface : `python backend/launcher.py --no-browser` et `npm run dev` dans `frontend` (5173, relaie `/api` et `/health` vers 8030).

`npm run build` produit aussi le **lecteur autonome** (`frontend/dist-player/protolab-player.js`) inséré dans les exports HTML. L’export React part des fichiers de `backend/react_template` ; `proto/engine.ts` y est la copie de `frontend/src/player/engine.ts` (un test le vérifie).

### Connexion au modèle

Écran Paramètres, avec deux choix :

- **IA locale** : un modèle qui tourne sur le poste (Ollama, LM Studio ou tout serveur compatible OpenAI). Seuls l’URL et le nom du modèle sont demandés ; ni clé, ni certificat, ni proxy ne sont utilisés. Avec Ollama : `http://localhost:11434/v1` ; avec LM Studio : `http://localhost:1234/v1`. Les écrans chargés donnent de longues requêtes : si les réponses ignorent une partie de l’écran, augmentez la longueur de contexte dans l’outil (`OLLAMA_CONTEXT_LENGTH` pour Ollama).
- **IA d’entreprise** : URL du service compatible OpenAI et modèle (`mistral` par défaut). La clé API (chiffrée avec le compte Windows, ou rangée dans le trousseau sur Mac) et le certificat sont facultatifs, à renseigner si le service les demande.

Pendant une demande, l’app dit ce que fait le modèle et depuis combien de temps, et « Arrêter » l’interrompt (`backend/ai_activity.py`, `frontend/src/lib/aiCalls.ts`). Le délai maximal compte le temps sans aucun signe du modèle, pas la durée de la réponse.

Une clé et un certificat déjà enregistrés sont gardés, sans être utilisés, tant que « IA locale » est choisi. Un fichier `.env` à côté de l’exe est prioritaire (`CUSTOM_AI_KIND` : `local` ou `entreprise`, `CUSTOM_API_BASE`, `CUSTOM_API_KEY`, `CUSTOM_CA_BUNDLE`, `CUSTOM_MODEL`, `CUSTOM_TIMEOUT_SECONDS`, `CUSTOM_MAX_OUTPUT_TOKENS`, `CUSTOM_VISION`).

### Données

Tout reste sur le poste, dans `%APPDATA%\ProtoLab` (Windows) ou `~/.config/protolab` (Mac) : `projects/<id>/` (sources, réglages, versions figées) et `libraries/global.json`. `PROTOLAB_CONFIG_DIR` change ce dossier.

## Sécurité

ProtoLab n’écoute que sur `127.0.0.1` et n’accepte de modifications que de sa propre interface : une page web ouverte dans le navigateur ne peut ni lire ni changer les projets. Détails, et ce qui reste à la charge de l’équipe (dossier partagé, signature de l’exe, chiffrement du disque) : [SECURITY.md](SECURITY.md). Les tests utilisent `TestClient(app, base_url="http://127.0.0.1")` : l’hôte `testserver` est refusé, c’est voulu.

## Contrat du portail

- port réservé **8030** (SpecGen 8010, DocAnalyser 8020, AuditErgo 8501) ;
- `ProtoLab.exe --port N` : port imposé, sortie code 2 s’il est pris par une autre app ;
- `--no-browser`, `--version` ;
- `GET /health` → `{"status":"ok","app":"protolab","name":"ProtoLab","version":"…"}`, même sans IA configurée.

## Tests

```bash
python -m pytest                         # le backend ; le modèle n’est jamais appelé (fixture fake_llm)
cd frontend && npx tsc --noEmit -p . && npm run build
npm test                                 # la logique du lecteur : règles, calculs, tableaux, recherche (Vitest)
npm run test:types                       # les types des tests
npx playwright install chromium          # une fois
npm run test:e2e                         # le lecteur dans un vrai navigateur : dans l’app et dans un fichier exporté
```

Les parcours Playwright demandent `npm run build` avant, et le Python du projet (`PYTHON` choisit un autre exécutable, `E2E_CHROMIUM` un Chromium déjà installé). Ils démarrent ProtoLab sur le port 8731, dans un dossier de données temporaire.

Les maquettes de test (`tests/fixtures/*.json`) sont produites par `python tests/make_fixtures.py`.

## Où est le code

- **Backend** : `main.py` assemble l’app ; les routes sont dans les fichiers `*_api.py`, un par partie (Figma, écrans, éditeur, données, prototype et exports…). Ce qu’ils partagent est dans `api_common.py` et `overview.py`, ce que « Annuler » sait reprendre dans `changes.py`. `automatic.py` recense ce qui réagit seul, avec sa raison, et retire ce qui est désactivé : un nouvel automatisme s’y ajoute.
- **Lecteur** (`frontend/src/player`) : `Player.tsx` garde l’état et affiche les écrans. `screen/` dit ce que montre et fait un écran (`data`, `rules`, `texts`, `actions`, `drag`, puis les calques) ; les fichiers `use…` portent la navigation, les interactions Figma, l’animation et l’enregistrement des tests. `rules.ts`, `engine.ts`, `tables.ts` et `query.ts` calculent, sans affichage.

## Versions

Le numéro vit uniquement dans `VERSION`. Pour publier :

1. lancer `python scripts/bump_version.py patch|minor|major` ;
2. relire le CHANGELOG ;
3. fusionner la PR de version sur `main`.

La fusion crée la release `vX.Y.Z`, avec les notes de sa section du CHANGELOG, et y joint `ProtoLab-X.Y.Z.exe` ainsi que `ProtoLab-X.Y.Z-mac-intel.zip` et `ProtoLab-X.Y.Z-mac-apple.zip` (`.github/workflows/release.yml`). Les builds Windows et Mac ne tournent que pour les releases (ou à la main) ; le build Mac tourne aussi sur une PR qui modifie sa recette.

## Limites

- Pas d’édition visuelle : on corrige la mise en page dans Figma et on réimporte.
- Les interactions de variantes câblées dans la bibliothèque Figma (« au survol, passer à… ») ne sont pas encore lues : les états sont choisis d’après le nom des variantes.
- Pas encore d’onglets ni de modales superposées : un écran par frame (une modale Mapline maquettée s’affiche comme un écran).
- Les images ne sont pas récupérées par ProtoLab : votre script les ajoute (voir « Images et rendus Figma »).
- Smart animate est approché par un fondu ; les polices de l’entreprise qui ne sont pas installées sur le poste s’ajoutent par leur fichier (.ttf, .otf, .woff2), avec le dossier ou dans « Fichiers importés ». L’export les contient : vérifier que leur licence le permet.
