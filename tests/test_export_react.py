"""The React project: what the screens become, and names, texts and styles that cannot get out of their place.

That it compiles and runs like the player was checked by hand (npm install, npm run build)."""
import io
import json
import re
import zipfile
from pathlib import Path

import export_react
import react_components
from test_react_components import BUTTON

ROOT = Path(__file__).resolve().parent.parent


def text(node_id, value, name="Texte", **extra):
    return {"id": node_id, "name": name, "type": "text", "style": {"color": "#111111"}, "text": value, **extra}


def box(node_id, name, children=(), **extra):
    return {"id": node_id, "name": name, "type": "box", "style": {"display": "flex", "width": "200px"}, "children": list(children), **extra}


def screen(screen_id, name, root, **behaviors):
    return {"id": screen_id, "name": name, "width": 390, "height": 844, "root": root, "links": [], "behaviors": behaviors}


def model(*screens, **extra):
    return {"screens": list(screens), "start": screens[0]["id"], "entities": [], "seed": {}, "theme": {"primary": "#0D5E52", "font": "Roboto"}, **extra}


def files(data, react=None, images=None):
    return export_react.build_files(data, "Mon essai", react or {}, images or {})


def test_a_project_exports_as_a_zip(client, mockup):
    pid = client.post("/api/projects", json={"name": "Congés d'été"}).json()["id"]
    assert client.get(f"/api/projects/{pid}/export-react").status_code == 400  # no screen yet
    client.post(f"/api/projects/{pid}/figma", files={"files": ("ecrans.json", io.BytesIO(json.dumps(mockup).encode()), "application/json")})
    response = client.get(f"/api/projects/{pid}/export-react")
    assert response.status_code == 200 and response.headers["content-type"] == "application/zip"
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    names = archive.namelist()
    folder = names[0].split("/")[0]
    assert folder == "conges-d-ete-react" and all(name.startswith(f"{folder}/") and ".." not in name for name in names)
    for path in ("package.json", "index.html", "src/App.tsx", "src/base.css", "src/proto/index.tsx", "README.md"):
        assert f"{folder}/{path}" in names
    assert len([name for name in names if re.search(r"/src/screens/\w+\.tsx$", name)]) == len(client.get(f"/api/projects/{pid}/prototype").json()["screens"])


def test_links_fields_and_lists_are_written_as_code():
    field = box("f", "Champ e-mail", [box("fb", "Boîte", [text("fv", "Votre e-mail")])], role="input", input={"box": "fb", "valueText": "fv", "placeholder": "Votre e-mail", "label": "E-mail", "multiline": False})
    form = screen("a", "Inscription", box("r", "Écran", [field, box("b", "Bouton", [text("bt", "Envoyer")], role="button"), text("l", "Annuler", nav={"kind": "back"})]),
                  fields={"f": {"entity": "compte", "field": "email", "required": True, "format": "email", "message": ""}},
                  actions={"b": {"type": "submit", "entity": "compte", "target": "z"}})
    items = [box(f"i{n}", "Ligne", [text(f"i{n}t", f"Compte {n}")]) for n in (1, 2)]
    table = screen("z", "Mes comptes", box("r2", "Écran", [box("li", "Liste", items), text("n", "2 comptes")]),
                   lists={"li": {"entity": "compte", "template": "i1", "items": ["i1", "i2"], "fields": {"i1t": "email"}, "target": "a"}},
                   bindings={"n": {"entity": "compte", "field": "", "aggregate": "count"}})
    out = files(model(form, table))
    first, second = out["src/screens/Inscription.tsx"], out["src/screens/MesComptes.tsx"]
    assert 'form.submit({ create: "compte", then: "MesComptes" })' in first
    assert '<input type="email"' in first and '{...form.field("email")}' in first and "required: true" in first
    assert re.search(r'<button [^>]*onClick=\{\(\) => app\.back\(\)\}>Annuler</button>', first)
    assert 'form.list("compte").map((item) => (' in second and "Compte 2" not in second
    assert 'app.choose("compte", item.id); app.go("Inscription")' in second and '{app.count("compte")}' in second


def test_variants_are_chosen_by_a_click():
    def tab(node_id, label, state):
        return box(node_id, "Onglet", [text(node_id + "t", label, "Libellé")], component={"key": "k", "name": "Onglet", "set": "Onglet", "setKey": "s", "props": {"État": state}})
    variants = {"s": [{"name": state, "props": {"État": state}, "tree": box("v" + state, "Onglet", [text("vt" + state, "Libellé", "Libellé")], style={"backgroundColor": color})} for state, color in (("Actif", "#FF0000"), ("Repos", "#00FF00"))]}
    select = {"type": "select", "props": {"État": "Actif"}, "target": None, "entity": None}
    code = files(model(screen("a", "Onglets", box("r", "Écran", [tab("t1", "Un", "Actif"), tab("t2", "Deux", "Repos")]), actions={"t1": select, "t2": select}), variants=variants))["src/screens/Onglets.tsx"]
    # The first one, chosen in the mockup, goes back to rest when the second is clicked; and the other way round.
    assert 'form.setVariants({ onglet2: "Actif", onglet: "Repos" })' in code
    assert 'form.setVariants({ onglet: "", onglet2: "" })' in code
    assert 'form.variant("onglet2") === "Actif" ? (' in code


def test_the_components_of_the_user_come_with_their_imports():
    react = {"src/ui/Button.tsx": {"source": BUTTON.replace('"./utils"', '"@/lib/utils"') + 'import "./button.scss";\nimport { motion } from "framer-motion";\n', "code": ""}, "src/lib/utils.ts": {"source": "export const cx = (...a: string[]) => a.join(' ');", "code": ""}}
    saved = react_components.describe(None, react)
    component = saved["components"][0]
    root = box("r", "Écran", [box("b", "Bouton", react={"component": component["id"], "props": {"label": 'Dire "oui"', "variant": "ghost", "loading": True}}, nav={"kind": "navigate", "screen": "a"})])
    out = files(model(screen("a", "Accueil", root), react=react_components.player_bundle(saved, react, {})), react)
    code = out["src/screens/Accueil.tsx"]
    assert 'import { Button } from "../components/src/ui/Button";' in code
    assert '<Button label={"Dire \\"oui\\""} variant="ghost" loading />' in code
    source = out["src/components/src/ui/Button.tsx"]
    assert 'from "../lib/utils"' in source and 'import "../../manquant"' in source and "src/components/manquant.ts" in out
    assert json.loads(out["package.json"])["dependencies"]["framer-motion"] == "*" and "framer-motion" in out["README.md"]


def test_names_texts_and_styles_stay_in_their_place():
    evil = '</div>{alert(1)}<script>"`${x}`\u2028*/'
    root = box("r", evil, [text("t", evil, evil, style={"color": "red;} body{display:none", "background": 'url("x"', "x;}y": "1", "fontSize": "12px"}),
                           text("u", "lien", nav={"kind": "url", "url": "javascript:alert(1)"}),
                           box("s", "constructor", [], type="svg", viewBox='0 0 1 1" onload="x', paths=[{"d": '"/><b>', "fill": None, "rule": ""}])])
    data = model(screen("a", evil, root), screen("b", "App", box("r", "x")), screen("c", "app", box("r", "x")), screen("d", "../../x", box("r", "x")),
                 seed={"__proto__": [{"id": "1", "nom": evil}]}, entities=[{"name": "e", "label": evil, "fields": []}])
    out = export_react.build_files(data, evil, {}, {})
    assert all(re.fullmatch(r"[\w./-]+", path, re.A) and ".." not in path for path in out)
    names = [Path(path).stem for path in out if re.fullmatch(r"src/screens/\w+\.tsx", path)]
    assert len({name.lower() for name in names}) == 4 and "App" not in names
    code = next(content for path, content in out.items() if path.startswith("src/screens/Div") and path.endswith(".tsx"))
    assert "{" + json.dumps(evil, ensure_ascii=False).replace("\u2028", "\\u2028") + "}" in code
    assert "javascript:" not in code and "\u2028" not in code
    styles = "".join(content for path, content in out.items() if path.endswith(".module.css"))
    assert "display:none" not in styles and "url(" not in styles and "font-size: 12px" in styles
    assert '"__proto__":' not in out["src/data.ts"].replace('["__proto__"]:', "")
    assert "<script>\"" not in out["index.html"].split("</title>")[0]


def test_the_shared_files_are_those_of_the_player():
    for part in ("engine.ts", "press.ts"):
        assert (ROOT / "backend/react_template/proto" / part).read_text(encoding="utf-8") == (ROOT / "frontend/src/player" / part).read_text(encoding="utf-8")
