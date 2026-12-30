# Publier Proto Export sur la communauté Figma

À faire une fois, depuis **Figma de bureau** (Mac ou Windows, n’importe quel ordinateur), avec la double authentification activée sur le compte. Le plugin publié s’utilise ensuite aussi dans Figma en ligne.

1. Télécharger le dossier `figma-plugin` **complet** (`manifest.json`, `code.js` et `ui.html` ensemble).
2. Dans un fichier Figma : **Plugins › Development › Import plugin from manifest…**, choisir `manifest.json`.
3. Lancer le plugin une fois sur une vraie maquette, et importer le fichier obtenu dans ProtoLab.
4. **Plugins › Development › Manage plugins in development**, puis **Publish** sur Proto Export.
5. Remplir la fiche avec les textes ci-dessous, et envoyer. Figma relit le plugin, puis répond par e-mail.

Au moment de publier, Figma peut proposer un nouvel identifiant (`id`) pour `manifest.json` : l’accepter, puis reporter ce fichier dans le dépôt.

## Textes de la fiche

- **Name** : Proto Export
- **Tagline** : Export screens to files for prototyping tools
- **Category** : Import & export (ou la plus proche)
- **Icon** : `icon-128.png` · **Thumbnail** : `cover-1920x960.png`
- **Support contact** : à choisir (une adresse e-mail, ou la page « Issues » du dépôt)
- **Network access** : none

**Description**

> Export your Figma screens to a file you can open in a prototyping tool.
>
> Select screens, or nothing to take the whole page, and click Export. The file is saved to your downloads.
>
> What is in the file
> • The screens, with auto layout, texts, styles, images and icons
> • The prototype links and interactions
> • The variables used by the screens
>
> Under Options, you can export the component library of the file, or choose another format.
>
> Privacy: the plugin has no network access. It reads your file only when you click Export, never changes it, and saves the result on your computer.
>
> Made to work with ProtoLab, a free local app: https://github.com/aminart/protolab. The JSON follows the format of the Figma REST API, so other tools can read it.
>
> ---
>
> En français : sélectionnez vos écrans, ou rien pour prendre toute la page, puis « Exporter ». Le fichier arrive dans vos téléchargements. Le plugin n’accède pas à Internet et ne modifie jamais votre fichier.

## Si l’entreprise limite les plugins

Dans une organisation Figma, l’administrateur peut n’autoriser que les plugins approuvés. La demande se fait depuis la page du plugin. Arguments utiles : aucun accès réseau (`"allowedDomains": ["none"]`, bloqué par Figma lui-même), code public, aucune modification du fichier.
