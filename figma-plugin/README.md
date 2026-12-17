# Proto Export — plugin Figma

Envoie des écrans Figma à ProtoLab en un clic, depuis Figma, sans jeton Figma ni proxy. Exporte aussi pour d'autres outils : structure, auto-layout, liens de prototype, états des composants, variables, icônes, images.

## Installation (sans publication)

1. Récupère le dossier `figma-plugin` du dépôt ProtoLab sur ton poste.
2. Ouvre **Figma Desktop** (l'import de plugin en développement ne marche pas dans le navigateur).
3. Menu **Plugins → Development → Import plugin from manifest…** et choisis `manifest.json`.
4. Le plugin apparaît dans **Plugins → Development → Proto Export**.

Si ton organisation bloque les plugins en développement, il faut le publier en **plugin privé de l'organisation** (avec l'accord d'un admin Figma).

## Utilisation

Le plugin a deux onglets : **Écrans** (ci-dessous) et **Bibliothèque** (composants et variables, voir plus bas).

1. Sélectionne un ou plusieurs écrans (frames, ou une section entière).
2. Lance **Proto Export** et choisis :
   - **Écrans** : la sélection, tous les écrans de la page, ou les flows de prototype de la page. Avec « Ajouter les écrans reliés par les liens », le plugin suit tes liens On click → Navigate to et ajoute automatiquement les écrans de destination.
   - **Contenu** : états des composants (toutes les variantes, pour rejouer hover, erreur, sélectionné…), icônes en SVG, images, aperçus PNG.
   - **Destination** : ProtoLab, fichier ZIP, JSON unique, ou copie du JSON.
3. Clique sur **Exporter**. Les réglages sont mémorisés pour la prochaine fois.

## Conventions dans Figma

| Ce que tu fais dans Figma | Ce que l'export contient |
|---|---|
| Liens de prototype (On click, On hover, While pressing, After delay…) | `reactions` sur chaque calque, avec la destination et la transition |
| Variantes d'un composant (State=Default / Hover / Error) | `componentSets` avec l'arbre de chaque variante |
| Calque nommé `{{user.nom}}` | une donnée dynamique dans `bindings` (avec le texte d'exemple) |
| Frame de liste nommé `{{commandes[]}}` | une liste répétable dans `bindings` |
| Variables Figma (couleurs, nombres, textes) | `variables`, avec leurs valeurs par mode |
| Points de départ de flows | `flows` |

## Envoi vers ProtoLab

1. Lance ProtoLab, puis ouvre **Paramètres › Liaison avec Figma**.
2. Copie l'**adresse** (par défaut `http://127.0.0.1:8030/api/import/figma`) et la **clé de liaison**, et colle-les dans le plugin (destination « ProtoLab, envoi direct »). Le plugin s'en souvient.
3. Exporte. Les écrans arrivent dans le projet choisi dans « Projet ProtoLab » ; en « Automatique », dans le projet lié à ce fichier Figma (créé au premier envoi, au nom du fichier). Chaque écran est rangé à part : renvoyer un écran remplace seulement celui-là. Le bouton « Ouvrir dans ProtoLab » affiche le projet.

Pour ProtoLab, le plugin produit le **JSON de l'API Figma** (le même que le script, plus les variables utilisées par les écrans `scripts/export_figma.py`), complété de la géométrie des icônes, des images et des rendus PNG des écrans (pour la comparaison de fidélité). Les options « États des composants » et « Icônes en SVG » ne servent qu'aux exports pour d'autres outils.

**Sans envoi direct** : la destination « Fichier pour ProtoLab » télécharge ce même JSON, à importer dans ProtoLab comme un export Figma.

**La clé de liaison** empêche un site web ouvert dans le navigateur d'envoyer des écrans à ProtoLab à ta place. Si elle a circulé, crée-en une nouvelle dans ProtoLab et recolle-la dans le plugin.

**Port différent** (ProtoLab lancé avec `--port`) : ajoute l'adresse dans `manifest.json`, rubrique `devAllowedDomains`, puis relance le plugin. Figma bloque toute adresse absente de cette liste.

## Exporter une bibliothèque (composants et variables)

Onglet **Bibliothèque** du plugin : ouvre le fichier Figma de la bibliothèque, puis exporte.

- **Design system** : la bibliothèque commune à tous les projets (ProtoLab › Design system).
- **Bibliothèque d'un projet** : choisis le projet dans la liste (bouton ↻ pour la recharger).
- **Tous les composants du fichier** ou seulement **ceux de la page courante**.
- **Variables du fichier** : couleurs, tailles et textes, avec leurs modes. Le plugin les lit directement dans Figma : pas besoin de l'offre Enterprise, contrairement au script.

ProtoLab range les composants (avec toutes leurs variantes, pour rejouer les états) et les variables comme deux fichiers de la bibliothèque. Renvoyer le même fichier Figma remplace l'import précédent.

Sans envoi direct, « Fichier pour ProtoLab » télécharge un ZIP à importer dans Design system ou dans la bibliothèque du projet.

## Autres outils : format du ZIP

```
export.json          tout l'export (sans les images)
assets/img-….png     images de remplissage (photos, illustrations)
assets/svg-….svg     icônes (dédoublonnées)
previews/….png       aperçus des écrans (si coché)
```

Dans `export.json`, chaque image ou icône est référencée par une clé `asset`, et `assets[clé].file` donne le chemin du fichier.

## Structure de `export.json`

```text
format, version, source { fileName, fileKey, page, exportedAt }
flows[]          { name, screenId }
screens[]        { id, name, page, width, height, preview?, tree }
  tree           nœud : id, name, type, box (position dans l'écran), width, height,
                 layout (auto-layout : mode, gap, padding, alignements, wrap),
                 sizing (HUG / FILL / FIXED), child (layoutGrow, positionnement absolu…),
                 fills, strokes, effects, cornerRadius, opacity, clipsContent,
                 overflowDirection (scroll), text { characters, segments[] },
                 component, componentProperties, reactions[], variables, binding, asset,
                 children[]
components       composants utilisés (nom, set, propriétés de variante)
componentSets    jeux de variantes avec l'arbre de chaque état
variables, variableCollections
bindings[]       { nodeId, path, nodeType, sample }
fonts[]          polices utilisées
assets           { clé: { kind, mime, file } }
missingScreens[] écrans ciblés par un lien mais non exportés
warnings[]
```

## Limites connues

- Les polices ne sont pas exportées (seulement leur nom dans `fonts`). Le rendu HTML doit les charger lui-même.
- Les vidéos et les fills d'images animées ne sont pas exportés.
- Les icônes sont détectées automatiquement : un groupe ou une instance de 64 px maximum qui ne contient que des formes vectorielles.
- Les variables d'une bibliothèque distante non importée dans le fichier peuvent manquer (elles apparaissent alors dans `warnings`).
