# Proto Export — Figma plugin

*Français plus bas.*

Export Figma screens and component libraries to files, for prototyping tools, code generators or any tool that reads the Figma API. **No network access, no account, no token**: everything stays on your computer.

## What it exports

**Screens** (selected screens, all screens of the page, or the prototype flows; screens reached by prototype links can be added automatically), in one of these formats:

- **Figma API JSON** (`.json`): the same JSON as the Figma REST API (`GET /v1/files/:key/nodes`), completed with what the API alone does not give: the geometry of vector layers (`fillGeometry`, `strokeGeometry`), the variables used (`GET /v1/files/:key/variables/local` format), the images (`imageRef` → data URL) and a PNG render of each screen. Prototype interactions are included, as in the API.
- **Structured ZIP**: a simplified, documented JSON (`export.json`: layout, auto layout, styles, texts, prototype interactions, component states, variables, `{{…}}` data bindings) plus images and SVG icons as separate files.
- **Single structured JSON**: the same, images embedded as data URLs.
- **Copy**: the structured JSON to the clipboard (no images).

**Library**: all components of the file (or of the current page), with all their variants, in the Figma API format, plus the local variables with their collections and modes — even without a Figma Enterprise plan. Downloaded as one ZIP.

## Install

- From the Figma Community: search for **Proto Export**.
- In development: Figma desktop app › **Plugins › Development › Import plugin from manifest…**, then pick `manifest.json` from this folder.

The interface is in French or English, following the language of Figma.

## Privacy

The plugin reads the open file only when you click **Export**, and writes files on your computer. `manifest.json` declares no network access (`"allowedDomains": ["none"]`): Figma blocks any request it would try to make.

## File formats

### Figma API JSON

```text
format: "figma-rest-export", version: 1
name, source { fileName, page, exportedAt }
screens[]     { id, name }
nodes         { <screen id>: { document, components, componentSets, styles } }   ← as GET /v1/files/:key/nodes
variables     { meta: { variables, variableCollections } } | null                ← as GET /v1/files/:key/variables/local
images        { <imageRef>: "data:image/…;base64,…" }
renders       { <screen id>: "data:image/png;base64,…" }
missingScreens[]  screens reached by a link but not exported
warnings[]
```

### Library ZIP

```text
<File name>.json              { name, nodes: { <id>: { document, components, componentSets, styles } } }
<File name> (variables).json  { meta: { variables, variableCollections } }
```

### Structured JSON

```text
format: "figma-proto-export", version: 1
screens[]   { id, name, page, width, height, preview?, tree }
  tree      node: id, name, type, box, width, height, layout (auto layout), sizing, child,
            fills, strokes, effects, cornerRadius, opacity, clipsContent, overflowDirection,
            text { characters, segments[] }, component, componentProperties,
            reactions[] (prototype), variables, binding ({{…}} in the layer name), asset, children[]
components, componentSets (with the tree of each variant), variables, variableCollections,
bindings[], fonts[], assets { key: { kind, mime, file } }, missingScreens[], warnings[]
```

## Known limits

- Fonts are not exported (only their names).
- Videos and animated image fills are not exported.
- Structured format: icons are detected automatically (a group or instance of at most 64 px made of vector shapes only).

---

# Proto Export — plugin Figma (français)

Exporte des écrans et des bibliothèques de composants Figma dans des fichiers, pour un outil de prototypage, un générateur de code ou tout outil qui lit l’API Figma. **Aucun accès réseau, aucun compte, aucun jeton** : tout reste sur ton ordinateur.

## Ce qu’il exporte

**Écrans** (sélection, tous les écrans de la page, ou flows de prototype ; les écrans reliés par les liens peuvent s’ajouter seuls), au choix :

- **JSON de l’API Figma** : le même JSON que l’API REST de Figma, complété de la géométrie des icônes, des variables utilisées, des images et d’un rendu PNG de chaque écran. C’est le format à importer dans ProtoLab.
- **ZIP structuré** : un JSON simplifié et documenté, plus les images et les icônes SVG à part.
- **JSON structuré unique** : le même, images intégrées.
- **Copier** : le JSON structuré dans le presse-papiers (sans images).

**Bibliothèque** : tous les composants du fichier (ou de la page), avec leurs variantes, et les variables locales avec leurs collections et leurs modes, même sans l’offre Enterprise de Figma. Un seul ZIP.

## Avec ProtoLab

- Écrans : importer le fichier « JSON de l’API Figma » comme un export Figma. Chaque écran devient un export à part, et le premier export met le projet en mode direct.
- Bibliothèque : importer le ZIP dans **Design system** ou dans la bibliothèque d’un projet.

## Publier sur la communauté Figma

1. Figma Desktop › **Plugins › Development › Proto Export › Publish** (le plugin doit avoir été importé depuis ce `manifest.json`).
2. Figma remplace l’`id` du manifeste par celui qu’il attribue : **reporter ce nouvel `id` dans `manifest.json`** et le committer, pour publier les versions suivantes.
3. Fiche du plugin :
   - **Nom** : Proto Export (vérifier qu’il est libre ; sinon, en choisir un autre et le mettre aussi dans `manifest.json`).
   - **Description courte** : « Export screens and component libraries to files: Figma API JSON with prototype links, variables, icons and images. No network access. »
   - **Icône** : `publish/icon-128.png` ; **image de couverture** : `publish/cover-1920x960.png`.
   - **Catégorie** : Prototyping, ou Import & export.
   - **Accès réseau** : aucun (déjà déclaré dans le manifeste).
4. Figma relit le plugin avant de le publier (quelques jours).

## Limites connues

- Les polices ne sont pas exportées (seulement leur nom).
- Les vidéos et les images animées ne sont pas exportées.
- Format structuré : les icônes sont repérées seules (groupe ou instance de 64 px au plus, fait uniquement de formes vectorielles).
