# Sécurité de ProtoLab

ProtoLab est une application locale : un serveur qui écoute seulement sur `127.0.0.1` (port 8030) et sert son interface au navigateur. « Local » ne veut pas dire « à l’abri » : n’importe quelle page web ouverte dans le navigateur peut envoyer des requêtes à `127.0.0.1`. Voici ce qui l’en empêche, et ce qui reste à la charge de l’équipe.

## Risques et protections

| Risque | Protection |
| --- | --- |
| Une page web piégée envoie des requêtes à ProtoLab (« CSRF ») : supprimer un projet, changer l’adresse du modèle IA ou le certificat de l’entreprise pour détourner les échanges | Toute requête qui modifie (POST, PUT, PATCH, DELETE) doit venir de l’interface de ProtoLab (en-tête `Origin` identique, ou `Sec-Fetch-Site` même origine) ; sinon 403 (`backend/securite.py`) |
| Un site fait pointer son propre nom de domaine vers 127.0.0.1 pour lire les réponses (« DNS rebinding ») | Seuls les noms d’hôte `127.0.0.1`, `localhost` et `::1` sont acceptés |
| L’interface affichée dans une page tierce pour faire cliquer l’utilisateur à son insu | `X-Frame-Options: DENY`, `frame-ancestors 'none'` |
| Une page piégée se fait passer pour le plugin Figma (requête sans origine, « null ») pour importer des écrans | Seules les routes `/api/import/figma`, `/api/import/figma/library` et `/api/import/figma/projects` acceptent l’origine « null », et seulement avec la clé de liaison du poste (aléatoire, comparée en temps constant, renouvelable dans Paramètres) ; les autres routes la refusent (`backend/figma_link.py`) |
| Un autre site lit les fichiers servis (images des maquettes) | `Cross-Origin-Resource-Policy: same-origin`, pas de CORS (seule exception : les réponses des routes du plugin sont lisibles par le plugin Figma, avec la clé de liaison) |
| Une image SVG piégée (dans un export Figma ou une archive) exécute un script en ouvrant son adresse | Les images sont servies avec une politique qui interdit tout script (`sandbox`) |
| Un lien « javascript: » placé dans une maquette Figma | Seuls les liens `http(s)`, `mailto:` et `tel:` sont repris, côté serveur et côté lecteur |
| Un nom d’écran ou un texte de maquette qui contient `</script>` casse l’export HTML et y injecte du code | Dans l’export, chaque `<` des données est écrit `<` |
| Une archive .zip faite pour exploser en mémoire, ou dont les chemins sortent du dossier (`../`) | 50 Mo au plus par fichier décompressé, 500 Mo par archive ; les noms d’images sont refaits par le serveur |
| Un fichier envoyé énorme | 300 Mo au plus par fichier, 1 Mo pour un certificat |
| Identifiants dans les adresses (projet, export, version, image) qui remontent l’arborescence | Expressions régulières strictes, sinon « introuvable » |
| Une clé API contenant un retour à la ligne ajoute une commande au trousseau macOS | Tout caractère de contrôle est refusé dans la clé, l’URL et le nom du modèle |
| La clé API lue par l’interface | Jamais renvoyée : seulement ses 4 derniers caractères ; chiffrée par Windows (DPAPI) ou dans le trousseau macOS |
| Le texte des maquettes affiché dans l’interface | React échappe tout ; aucun `innerHTML` |
| Ce que le modèle IA renvoie (chat, enrichissement) | Chaque comportement est vérifié contre les écrans, calques, données et variables existants avant d’être appliqué |

## À la charge de l’équipe

- **Qui peut écrire dans le dossier partagé d’où l’on lance l’exe peut exécuter du code sur tous les postes.** Limiter l’écriture aux personnes qui préparent les versions.
- **L’exe n’est pas signé** : Windows SmartScreen affiche une alerte. Une signature de code de l’entreprise prouverait son origine.
- **Données au repos** : les projets (maquettes, données fictives, historique) sont en clair dans le profil utilisateur (`%APPDATA%\ProtoLab`). Pour des maquettes confidentielles, activer BitLocker ; supprimer un projet efface tout son dossier.
- **Le modèle IA de l’entreprise** reçoit les textes des maquettes et du document de contexte : ne l’utiliser qu’avec un service autorisé à les recevoir.

## Signaler un problème

Ouvrir un « Security advisory » privé sur le dépôt GitHub (onglet Security › Report a vulnerability), plutôt qu’une issue publique.
