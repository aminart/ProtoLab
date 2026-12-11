#!/usr/bin/env python3
"""Exporte des écrans Figma pour ProtoLab, en passant par le proxy de l'entreprise.

Un seul fichier .json à déposer dans ProtoLab : les écrans (avec la géométrie des icônes), les
images des calques et le rendu de chaque écran par Figma (pour la comparaison). Python 3.9 ou plus,
sans rien à installer.

Exemples (Windows : remplacez python3 par python) :
    python3 export_figma.py "https://www.figma.com/design/AbC123/Portail?node-id=12-345"
    python3 export_figma.py "https://www.figma.com/design/AbC123/Portail" --page "Prototype"
    python3 export_figma.py "https://www.figma.com/design/AbC123/Portail" --pages
    python3 export_figma.py "https://www.figma.com/design/XyZ789/Bibliotheque" --bibliotheque
    python3 export_figma.py --test

Jeton Figma : variable d'environnement FIGMA_TOKEN (sinon il est demandé, sans s'afficher).
    Windows : setx FIGMA_TOKEN "figd_…"   puis rouvrir l'invite de commandes.
    Mac     : export FIGMA_TOKEN="figd_…"  (dans ~/.zshrc pour le garder).

Deux façons de joindre Figma :
    - curl.exe (par défaut sous Windows, s'il est présent : il est fourni avec Windows 10 et 11).
      Il passe par le proxy avec l'authentification de votre session Windows, sans mot de passe
      à donner, et utilise les certificats de Windows : comme un script qui marche déjà avec curl.exe ;
    - Python seul (par défaut sur Mac et Linux).
    --curl ou --python pour choisir ; ou "transport": "curl" | "python" dans export_figma.json.
    Options de curl à reprendre d'un script existant : "curl_options": ["--proxy-ntlm", "--ssl-no-revoke"].

Proxy de l'entreprise, dans cet ordre :
    1. --proxy http://proxy.entreprise.fr:8080  (ou http://identifiant:motdepasse@proxy:8080)
    2. les variables HTTPS_PROXY / HTTP_PROXY ;
    3. le proxy du système (Windows : réglages Internet ; Mac : Préférences Réseau).
    Un proxy par fichier PAC (« configuration automatique ») n'est pas lu : donnez son adresse
    avec --proxy. Un proxy qui exige l'authentification Windows (NTLM) sans mot de passe
    n'est pas géré directement : passez par un relais local comme « px », puis --proxy http://127.0.0.1:3128.

Réglages enregistrés une fois pour toutes : un fichier export_figma.json à côté du script,
    {"proxy": "http://proxy.entreprise.fr:8080", "ca": "C:\\Users\\moi\\certificat.crt", "dossier": "C:\\Users\\moi\\Exports"}
    (les options de la ligne de commande passent avant).

Certificat de l'entreprise (proxy qui inspecte le HTTPS) : le magasin de certificats du système
est utilisé ; si l'erreur « CERTIFICATE_VERIFY_FAILED » apparaît, ajoutez --ca chemin\\vers\\certificat.crt
(le même fichier que dans les paramètres de ProtoLab).
"""
from __future__ import annotations

import argparse
import base64
import getpass
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Iterator

API = os.environ.get("FIGMA_API", "https://api.figma.com/v1")
RENDER_BATCH = 40
TIMEOUT = 120
RETRIES = 4


class ExportError(RuntimeError):
    """Une erreur expliquée en français, affichée sans trace."""


# --- Connexion ------------------------------------------------------------------------


def build_opener(proxy: str | None, ca: str | None) -> urllib.request.OpenerDirector:
    context = ssl.create_default_context()  # magasin du système (Windows, Mac)
    if ca:
        if not Path(ca).is_file():
            raise ExportError(f"Certificat introuvable : {ca}")
        context.load_verify_locations(cafile=ca)
    proxies = {"http": proxy, "https": proxy} if proxy else urllib.request.getproxies()
    return urllib.request.build_opener(urllib.request.ProxyHandler(proxies), urllib.request.HTTPSHandler(context=context))


def explain(error: BaseException, url: str) -> ExportError:
    text = str(error)
    if isinstance(error, urllib.error.HTTPError):
        if error.code == 403:
            return ExportError("Figma refuse l'accès (403) : jeton invalide ou expiré, ou fichier non partagé avec votre compte.")
        if error.code == 404:
            return ExportError("Fichier ou élément introuvable (404) : vérifiez le lien Figma.")
        if error.code == 407:
            return ExportError("Le proxy demande une authentification (407) : --proxy http://identifiant:motdepasse@proxy:port, ou un relais local (voir l'aide).")
        return ExportError(f"Figma a répondu {error.code} pour {url.split('?')[0]}.")
    if "CERTIFICATE_VERIFY_FAILED" in text:
        return ExportError("Certificat refusé : le proxy inspecte le HTTPS. Ajoutez --ca avec le certificat de l'entreprise (.crt).")
    if isinstance(error, (socket.timeout, TimeoutError)) or "timed out" in text:
        return ExportError("Pas de réponse à temps : le proxy est-il le bon ? Essayez --proxy, ou augmentez --delai.")
    if "CRYPT_E" in text or "SEC_E_UNTRUSTED_ROOT" in text:
        return ExportError(f"Certificat refusé par Windows ({text}). Ajoutez \"--ssl-no-revoke\" dans \"curl_options\", ou le certificat de l'entreprise avec --ca.")
    if "Tunnel connection failed" in text:
        return ExportError(f"Le proxy refuse la connexion vers Figma ({text}).")
    return ExportError(f"Connexion impossible : {text}. Vérifiez le proxy (--proxy) et le réseau.")


class Figma:
    def __init__(self, token: str, opener: urllib.request.OpenerDirector, timeout: float = TIMEOUT) -> None:
        self.token = token
        self.opener = opener
        self.timeout = timeout

    def _open(self, url: str, headers: dict[str, str]) -> bytes:
        return self._open_python(url, headers)

    def _open_python(self, url: str, headers: dict[str, str]) -> bytes:
        for attempt in range(RETRIES):
            request = urllib.request.Request(url, headers={"User-Agent": "ProtoLab-export/1.0", **headers})
            try:
                with self.opener.open(request, timeout=self.timeout) as response:
                    return response.read()
            except urllib.error.HTTPError as error:
                if error.code in (429, 500, 502, 503, 504) and attempt < RETRIES - 1:
                    wait = float(error.headers.get("Retry-After") or 0) or 5 * (attempt + 1)
                    print(f"  Figma demande d'attendre ({error.code}) : nouvel essai dans {wait:.0f} s…")
                    time.sleep(min(wait, 60))
                    continue
                raise explain(error, url) from error
            except (urllib.error.URLError, OSError) as error:
                if attempt < RETRIES - 1 and "CERTIFICATE" not in str(error):
                    time.sleep(2 * (attempt + 1))
                    continue
                raise explain(getattr(error, "reason", error) if isinstance(error, urllib.error.URLError) else error, url) from error
        raise ExportError("Figma ne répond pas après plusieurs essais.")

    def get(self, path: str, **params: Any) -> dict[str, Any]:
        query = urllib.parse.urlencode({key: value for key, value in params.items() if value is not None})
        url = f"{API}{path}" + (f"?{query}" if query else "")
        raw = self._open(url, {"X-Figma-Token": self.token})
        data = json.loads(raw.decode("utf-8"))
        if isinstance(data, dict) and data.get("err"):
            raise ExportError(f"Figma : {data['err']}")
        return data

    def download(self, url: str) -> bytes:
        """Images et rendus : servis par le stockage de Figma, sans le jeton."""
        return self._open(url, {})


class CurlError(Exception):
    def __init__(self, code: int, retry_after: float, body: bytes) -> None:
        super().__init__(code)
        self.code, self.retry_after, self.body = code, retry_after, body


class CurlFigma(Figma):
    """Les mêmes requêtes, faites par curl.exe : proxy avec l'authentification de la session Windows
    (« -U : »), certificats du système. Le jeton passe par un fichier d'en-têtes temporaire, pour ne
    pas apparaître dans la liste des processus."""

    def __init__(self, token: str, curl: str, proxy: str | None, ca: str | None, options: list[str], timeout: float = TIMEOUT) -> None:
        super().__init__(token, None, timeout)  # type: ignore[arg-type]
        self.curl = curl
        self.proxy = proxy or _system_proxy()
        self.ca = ca
        self.options = options
        self.no_revoke = "--ssl-no-revoke" in options

    def _command(self, url: str, header_file: str | None, body: str, received: str) -> list[str]:
        command = [self.curl, "--silent", "--show-error", "--location", "--max-time", str(int(self.timeout)),
                   "--output", body, "--dump-header", received, "--write-out", "%{http_code}", "--user-agent", "ProtoLab-export/1.0"]
        if self.proxy:
            command += ["--proxy", self.proxy]
            # Authentification du proxy avec la session Windows (« -U : »), quelle que soit la méthode
            # (NTLM, Kerberos), sauf si les options de l'ancien script en choisissent une.
            methods = ("--proxy-anyauth", "--proxy-ntlm", "--proxy-negotiate", "--proxy-basic", "--proxy-digest")
            if not any(option in methods for option in self.options):
                command.append("--proxy-anyauth")
            has_user = "@" in self.proxy.split("://", 1)[-1] or any(option in ("--proxy-user", "-U") for option in self.options)
            if not has_user:
                command += ["--proxy-user", ":"]
        if self.ca:
            command += ["--cacert", self.ca]
        if self.no_revoke and "--ssl-no-revoke" not in self.options:
            command.append("--ssl-no-revoke")
        command += self.options
        if header_file:
            command += ["--header", f"@{header_file}"]
        return command + [url]

    def _once(self, url: str, headers: dict[str, str]) -> bytes:
        with tempfile.TemporaryDirectory(prefix="protolab-figma-") as folder:
            body, received = os.path.join(folder, "corps"), os.path.join(folder, "entetes")
            header_file = None
            if headers:
                header_file = os.path.join(folder, "envoi")
                Path(header_file).write_text("".join(f"{key}: {value}\n" for key, value in headers.items()), encoding="utf-8")
            result = subprocess.run(self._command(url, header_file, body, received), capture_output=True, text=True, timeout=self.timeout + 30)
            if result.returncode != 0:
                message = (result.stderr or "").strip()
                if not self.no_revoke and ("CRYPT_E_NO_REVOCATION_CHECK" in message or "CRYPT_E_REVOCATION_OFFLINE" in message):
                    # Le proxy empêche Windows de vérifier la révocation du certificat : on réessaie sans.
                    print("  Vérification de révocation impossible derrière le proxy : nouvel essai avec --ssl-no-revoke.")
                    self.no_revoke = True
                    return self._once(url, headers)
                raise CurlError(-result.returncode, 0, message.encode())
            code = int((result.stdout or "0").strip()[-3:] or 0)
            content = Path(body).read_bytes() if os.path.exists(body) else b""
            if code >= 400:
                retry = re.search(r"(?im)^retry-after:\s*(\d+)", Path(received).read_text(errors="replace")) if os.path.exists(received) else None
                raise CurlError(code, float(retry.group(1)) if retry else 0, content)
            return content

    def _open(self, url: str, headers: dict[str, str]) -> bytes:
        for attempt in range(RETRIES):
            try:
                return self._once(url, headers)
            except CurlError as error:
                if error.code in (429, 500, 502, 503, 504) and attempt < RETRIES - 1:
                    wait = error.retry_after or 5 * (attempt + 1)
                    print(f"  Figma demande d'attendre ({error.code}) : nouvel essai dans {wait:.0f} s…")
                    time.sleep(min(wait, 60))
                    continue
                if error.code > 0:
                    raise explain(urllib.error.HTTPError(url, error.code, "", {}, None), url) from None  # type: ignore[arg-type]
                message = error.body.decode(errors="replace")
                if "407" in message:
                    raise ExportError("Le proxy refuse l'authentification (407) : reprenez les options de curl de votre ancien script dans \"curl_options\".") from None
                if attempt < RETRIES - 1 and "SSL" not in message and "certificate" not in message.lower():
                    time.sleep(2 * (attempt + 1))
                    continue
                raise explain(OSError(message or f"curl a échoué (code {-error.code})"), url) from None
            except subprocess.TimeoutExpired:
                if attempt < RETRIES - 1:
                    continue
                raise ExportError("Pas de réponse à temps : augmentez --delai.") from None
        raise ExportError("Figma ne répond pas après plusieurs essais.")


def _system_proxy() -> str | None:
    """Le proxy du système (Windows : réglages Internet), que curl.exe ne lit pas seul."""
    proxies = urllib.request.getproxies()
    proxy = proxies.get("https") or proxies.get("http")
    if proxy and "://" not in proxy:
        proxy = "http://" + proxy
    return proxy


def find_curl() -> str | None:
    for name in ("curl.exe", "curl"):
        found = shutil.which(name)
        if found:
            return found
    return None


# --- Lien Figma -------------------------------------------------------------------------


def parse_link(link: str) -> tuple[str, list[str]]:
    """Clé du fichier et éléments (node-id=12-345 → 12:345) d'un lien Figma, ou d'une clé seule."""
    match = re.search(r"figma\.com/(?:file|design|proto|board)/([A-Za-z0-9]+)", link)
    key = match.group(1) if match else link.strip()
    if not re.fullmatch(r"[A-Za-z0-9]{10,}", key):
        raise ExportError("Lien Figma non reconnu : copiez le lien du fichier (Partager → Copier le lien).")
    query = urllib.parse.parse_qs(urllib.parse.urlparse(link).query)
    ids = [value.replace("-", ":") for item in query.get("node-id", []) for value in item.split(",") if value]
    return key, ids


# --- Ce qu'il faut récupérer ------------------------------------------------------------------


def walk(node: Any) -> Iterator[dict[str, Any]]:
    if isinstance(node, dict):
        yield node
        for child in node.get("children") or []:
            yield from walk(child)


def image_refs(payload: dict[str, Any]) -> set[str]:
    refs = set()
    for entry in (payload.get("nodes") or {}).values():
        for node in walk((entry or {}).get("document")):
            for paint in (node.get("fills") or []) + (node.get("strokes") or []):
                if isinstance(paint, dict) and paint.get("type") == "IMAGE" and paint.get("imageRef") and paint.get("visible", True):
                    refs.add(paint["imageRef"])
    return refs


def screen_ids(payload: dict[str, Any]) -> list[str]:
    """Les écrans exportés : l'élément lui-même, ou les frames d'une page ou d'une section."""
    ids: list[str] = []
    for entry in (payload.get("nodes") or {}).values():
        node = (entry or {}).get("document") or {}
        if node.get("type") in ("CANVAS", "SECTION"):
            for child in node.get("children") or []:
                if child.get("type") in ("FRAME", "COMPONENT", "INSTANCE") and child.get("visible", True):
                    ids.append(str(child["id"]))
                elif child.get("type") == "SECTION":
                    ids.extend(str(grand["id"]) for grand in child.get("children") or [] if grand.get("type") in ("FRAME", "COMPONENT", "INSTANCE"))
        elif node.get("id"):
            ids.append(str(node["id"]))
    return ids


def data_url(content: bytes) -> str:
    mime = "image/png"
    if content[:3] == b"\xff\xd8\xff":
        mime = "image/jpeg"
    elif content[:4] == b"GIF8":
        mime = "image/gif"
    elif content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        mime = "image/webp"
    elif content.lstrip()[:4] in (b"<svg", b"<?xm"):
        mime = "image/svg+xml"
    return f"data:{mime};base64," + base64.b64encode(content).decode("ascii")


def find_page(figma: Figma, key: str, wanted: str) -> tuple[str, str]:
    document = figma.get(f"/files/{key}", depth=1)
    pages = [(str(page["id"]), str(page.get("name", ""))) for page in (document.get("document") or {}).get("children") or []]
    norm = lambda text: re.sub(r"[^a-z0-9]", "", text.lower())  # noqa: E731
    for page_id, name in pages:
        if norm(name) == norm(wanted):
            return page_id, name
    for page_id, name in pages:
        if norm(wanted) and norm(wanted) in norm(name):
            return page_id, name
    raise ExportError(f"Page « {wanted} » introuvable. Pages du fichier : " + ", ".join(name for _, name in pages))


# --- Commandes ------------------------------------------------------------------------------


def export_screens(figma: Figma, key: str, ids: list[str], output: Path, images: bool, renders: bool, scale: float) -> None:
    print(f"Écrans : {', '.join(ids)}…")
    payload = figma.get(f"/files/{key}/nodes", ids=",".join(ids), geometry="paths")
    missing = [node_id for node_id, entry in (payload.get("nodes") or {}).items() if not entry]
    if missing:
        raise ExportError(f"Éléments introuvables dans le fichier : {', '.join(missing)}")
    screens = screen_ids(payload)
    print(f"  {len(screens)} écran(s) trouvé(s).")

    if images:
        refs = image_refs(payload)
        if refs:
            print(f"Images des calques : {len(refs)}…")
            addresses = (figma.get(f"/files/{key}/images").get("meta") or {}).get("images") or {}
            payload["images"] = {}
            for index, ref in enumerate(sorted(refs), 1):
                if addresses.get(ref):
                    payload["images"][ref] = data_url(figma.download(addresses[ref]))
                    print(f"  {index}/{len(refs)}", end="\r")
            print(f"  {len(payload['images'])} image(s) récupérée(s).        ")

    if renders and screens:
        print(f"Rendus des écrans par Figma (échelle {scale:g})…")
        payload["renders"] = {}
        for start in range(0, len(screens), RENDER_BATCH):
            batch = screens[start:start + RENDER_BATCH]
            addresses = figma.get(f"/images/{key}", ids=",".join(batch), format="png", scale=scale).get("images") or {}
            for node_id in batch:
                if addresses.get(node_id):
                    payload["renders"][node_id] = data_url(figma.download(addresses[node_id]))
            print(f"  {min(start + RENDER_BATCH, len(screens))}/{len(screens)}", end="\r")
        print(f"  {len(payload['renders'])} rendu(s) récupéré(s).        ")

    write(output, payload)


def export_library(figma: Figma, key: str, output: Path, variables: bool) -> None:
    print("Bibliothèque : composants et variantes (fichier entier, cela peut prendre un moment)…")
    payload = figma.get(f"/files/{key}", geometry="paths")
    write(output, payload)
    if variables:
        try:
            tokens = figma.get(f"/files/{key}/variables/local")
        except ExportError as error:
            print(f"  Variables non récupérées ({error}). L'API des variables est réservée aux offres Enterprise.")
            return
        write(output.with_name(output.stem + "-variables.json"), tokens)


def list_pages(figma: Figma, key: str) -> None:
    document = figma.get(f"/files/{key}", depth=2)
    print(f"Fichier « {document.get('name', '')} »")
    for page in (document.get("document") or {}).get("children") or []:
        frames = [child for child in page.get("children") or [] if child.get("type") in ("FRAME", "COMPONENT", "INSTANCE", "SECTION")]
        print(f"  Page « {page.get('name')} » (id {page.get('id')}) : {len(frames)} écran(s) ou section(s)")


def write(output: Path, payload: dict[str, Any]) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    size = output.stat().st_size / 1_000_000
    print(f"Écrit : {output} ({size:.1f} Mo)")


def read_settings() -> dict[str, Any]:
    path = Path(__file__).with_name("export_figma.json")
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except ValueError as error:
        raise ExportError(f"export_figma.json illisible : {error}") from error
    settings = {key: str(value) for key, value in data.items() if key in ("proxy", "ca", "dossier", "transport", "curl") and value}
    if isinstance(data.get("curl_options"), list):
        settings["curl_options"] = [str(option) for option in data["curl_options"]]  # type: ignore[assignment]
    return settings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Exporte des écrans Figma pour ProtoLab (images et rendus compris), par le proxy de l'entreprise.")
    parser.add_argument("lien", nargs="?", help="lien Figma du fichier, d'un écran ou d'une section (node-id=…)")
    parser.add_argument("--page", help="exporter tous les écrans d'une page, par son nom")
    parser.add_argument("--pages", action="store_true", help="lister les pages du fichier et s'arrêter")
    parser.add_argument("--bibliotheque", action="store_true", help="exporter une bibliothèque (composants et variantes)")
    parser.add_argument("--variables", action="store_true", help="avec --bibliotheque : exporter aussi les variables (offre Enterprise)")
    parser.add_argument("--sortie", "-o", help="fichier à écrire (par défaut : nom du fichier Figma .json)")
    parser.add_argument("--sans-images", action="store_true", help="ne pas récupérer les images des calques")
    parser.add_argument("--sans-rendus", action="store_true", help="ne pas récupérer le rendu des écrans")
    parser.add_argument("--echelle", type=float, default=1, help="échelle des rendus (1 par défaut, 2 pour un écran Retina)")
    parser.add_argument("--proxy", help="proxy de l'entreprise : http://proxy:port ou http://identifiant:motdepasse@proxy:port")
    parser.add_argument("--ca", help="certificat de l'entreprise (.crt), si le proxy inspecte le HTTPS")
    parser.add_argument("--delai", type=float, default=TIMEOUT, help="délai maximal d'une requête, en secondes")
    parser.add_argument("--test", action="store_true", help="vérifier la connexion à Figma et s'arrêter")
    way = parser.add_mutually_exclusive_group()
    way.add_argument("--curl", action="store_true", help="passer par curl.exe (authentification du proxy par la session Windows)")
    way.add_argument("--python", action="store_true", help="passer par Python seul")
    args = parser.parse_args(argv)
    settings = read_settings()
    args.proxy = args.proxy or settings.get("proxy")
    args.ca = args.ca or settings.get("ca")

    try:
        token = os.environ.get("FIGMA_TOKEN") or getpass.getpass("Jeton Figma (figd_…) : ").strip()
        if not token:
            raise ExportError("Jeton Figma manquant : définissez FIGMA_TOKEN, ou collez-le quand il est demandé.")
        transport = "curl" if args.curl else "python" if args.python else settings.get("transport") or ("curl" if os.name == "nt" else "python")
        curl = settings.get("curl") or find_curl()
        if transport == "curl" and not curl:
            if args.curl or settings.get("transport") == "curl":
                raise ExportError("curl.exe introuvable : indiquez son chemin dans export_figma.json (\"curl\"), ou passez par --python.")
            transport = "python"
        if transport == "curl":
            shown = args.proxy or _system_proxy()
            shown = re.sub(r"//[^@/]+@", "//***@", shown) if shown else None
            print(f"Connexion par curl ({curl})" + (f", proxy {shown}" if shown else ", sans proxy"))
            figma = CurlFigma(token, curl, args.proxy, args.ca, list(settings.get("curl_options") or []), args.delai)
        else:
            figma = Figma(token, build_opener(args.proxy, args.ca), args.delai)
        if args.test:
            me = figma.get("/me")
            print(f"Connexion à Figma réussie : {me.get('handle') or me.get('email') or 'compte reconnu'}.")
            return 0
        if not args.lien:
            parser.error("donnez le lien Figma (ou --test)")
        key, ids = parse_link(args.lien)
        if args.pages:
            list_pages(figma, key)
            return 0
        default_name = re.sub(r"[^\w-]+", "-", urllib.parse.urlparse(args.lien).path.rsplit("/", 1)[-1]).strip("-") or key
        output = Path(args.sortie or Path(settings.get("dossier") or ".") / f"{default_name}{'-bibliotheque' if args.bibliotheque else ''}.json")
        if args.bibliotheque:
            export_library(figma, key, output, args.variables)
            return 0
        if args.page:
            page_id, page_name = find_page(figma, key, args.page)
            print(f"Page « {page_name} »")
            ids = [page_id]
        if not ids:
            raise ExportError("Indiquez quoi exporter : un lien avec node-id (clic droit sur l'écran → Copier le lien), ou --page \"Nom\". --pages liste les pages.")
        export_screens(figma, key, ids, output, not args.sans_images, not args.sans_rendus, args.echelle)
        print("Déposez ce fichier dans ProtoLab : colonne de gauche, « Ajouter des maquettes ».")
        return 0
    except ExportError as error:
        print(f"Erreur : {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nInterrompu.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
