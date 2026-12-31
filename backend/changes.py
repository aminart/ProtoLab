"""The changes « Annuler » can take back, and the changes of one project made one after the other."""
from __future__ import annotations

import asyncio
import re

import project_store as store

# The changes « Annuler » can take back, named for the user.
UNDOABLE = [
    ("PUT", r"/tree/place$", "Maquette rangée"), ("POST", r"/tree/suggestions$", "Maquettes rangées selon les suggestions"),
    ("POST", r"/tree/cards$", "Carte ajoutée"), ("PATCH", r"/tree/cards/[^/]+$", "Carte modifiée"), ("DELETE", r"/tree/cards/[^/]+$", "Carte supprimée"),
    ("PUT", r"/tree/states/[^/]+$", "État renommé"), ("POST", r"/tree$", "Plan créé"), ("DELETE", r"/tree$", "Plan supprimé"),
    ("PATCH", r"/components/[^/]+$", "Composant modifié"), ("PUT", r"/automatic$", "Automatisme modifié"),
    ("PUT", r"/screens/[^/]+$", "Écran modifié"), ("PUT", r"/start$", "Écran de départ changé"),
    ("POST", r"/screens/[^/]+/links$", "Lien modifié"), ("POST", r"/screens/[^/]+/behaviors$", "Interaction modifiée"),
    ("DELETE", r"/screens/[^/]+/behaviors/.+$", "Interaction retirée"), ("DELETE", r"/screens/[^/]+/behaviors$", "Interactions de l’écran retirées"),
    ("POST", r"/screens/[^/]+/chat$", "Modification par le chat"), ("POST", r"/chat/[^/]+/undo$", "Demande au chat annulée"), ("POST", r"/screens/[^/]+/enrich$", "Écran rendu interactif"),
    ("POST", r"/link-ideas$", "Liens ajoutés"),
    ("PUT", r"/profiles$", "Profils modifiés"), ("PUT", r"/layout/[^/]+$", "Mise en page modifiée"), ("DELETE", r"/layout/[^/]+$", "Mise en page remise comme dans Figma"),
    ("POST", r"/data$", "Données importées"), ("PUT", r"/data/[^/]+/labels$", "Données renommées"), ("POST", r"/data/generate$", "Données générées"), ("DELETE", r"/data/[^/]+$", "Données retirées"), ("POST", r"/analyze$", "Analyse du contexte"),
    ("POST", r"/free-screens$", "Écran libre créé"), ("PUT", r"/free-screens/[^/]+$", "Écran libre modifié"), ("PUT", r"/added/[^/]+$", "Blocs de l’écran modifiés"), ("PUT", r"/texts/[^/]+$", "Texte modifié"), ("PUT", r"/kept/[^/]+$", "Valeur retenue modifiée"), ("PUT", r"/editable/[^/]+$", "Champ modifié"), ("DELETE", r"/free-screens/[^/]+$", "Écran libre supprimé"),
    ("PUT", r"/react/links/[^/]+$", "Composant relié à React"), ("DELETE", r"/react/links/[^/]+$", "Lien avec React retiré"),
    ("PUT", r"/variables$", "Variables modifiées"), ("PUT", r"/settings$", "Réglage du prototype modifié"),
    ("DELETE", r"/figma/[^/]+$", "Maquettes Figma retirées"), ("DELETE", r"/images$", "Images retirées"), ("DELETE", r"/fonts/[^/]+$", "Police retirée"), ("DELETE", r"/mapline$", "Arborescence Mapline retirée"),
    ("DELETE", r"/context$", "Document de contexte retiré"), ("DELETE", r"/specs/[^/]+$", "Spec retirée"),
    ("DELETE", r"/library/files/[^/]+$", "Fichier de bibliothèque retiré"), ("DELETE", r"/library$", "Bibliothèque retirée"),
    ("POST", r"/react/files$", "Code React enregistré"), ("DELETE", r"/react/files$", "Fichier React retiré"),
]
PROJECT_PATH = re.compile(r"^/api/projects/[a-z0-9_-]+(/.*)$")


# Long requests to the model that save nothing: the project stays editable while they run.
READ_ONLY = re.compile(r"/(screens/[^/]+/(describe|fidelity)|react/write|match)$")

PROJECT_LOCKS: dict[str, asyncio.Lock] = {}


async def name_the_change(request, call_next):
    """Names the change a request makes, so that its save can be undone. The changes of one
    project are made one after the other: two quick clicks never overwrite each other."""
    label = None
    match = PROJECT_PATH.match(request.url.path)
    changing = request.method in ("POST", "PUT", "PATCH", "DELETE")
    if match and changing:
        label = next((name for method, pattern, name in UNDOABLE if method == request.method and re.search(pattern, match.group(1))), None)
    token = store.CHANGE.set({"label": label} if label else None)
    try:
        if match and changing and not READ_ONLY.search(match.group(1)):
            project_id = request.url.path.split("/")[3]
            async with PROJECT_LOCKS.setdefault(project_id, asyncio.Lock()):
                return await call_next(request)
        return await call_next(request)
    finally:
        store.CHANGE.reset(token)
