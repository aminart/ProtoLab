/**
 * Une boutique de plantes inventée, telle que le plugin Figma l'exporte : connexion, liste, fiche,
 * panier, confirmation. ProtoLab y trouve seul les champs, la liste, le panier et les liens.
 */
type Layer = Record<string, unknown> & { id: string };
type Box = [x: number, y: number, width: number, height: number];

const colour = (r: number, g: number, b: number) => [{ type: "SOLID", color: { r, g, b, a: 1 } }];
const WHITE = colour(1, 1, 1);
const GREEN = colour(0.1, 0.42, 0.25);
const LINE = colour(0.8, 0.82, 0.85);

/** Every screen is drawn beside the previous one on the Figma page. */
const at = ([x, y, width, height]: Box) => ({ absoluteBoundingBox: { x, y, width, height } });
const text = (id: string, name: string, characters: string, box: Box, fontSize = 15, extra = {}): Layer => ({
  id, name, type: "TEXT", characters, ...at(box), fills: colour(0.1, 0.12, 0.16), style: { fontFamily: "Roboto", fontWeight: 400, fontSize }, ...extra,
});
const frame = (id: string, name: string, box: Box, children: Layer[], extra = {}): Layer => ({ id, name, type: "FRAME", ...at(box), children, fills: [], ...extra });
const to = (screen: string) => ({ interactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: screen, navigation: "NAVIGATE" }] }] });

const button = (id: string, label: string, [x, y]: [number, number], extra = {}): Layer =>
  frame(id, "Button", [x, y, 342, 48], [text(`${id}9`, "Label", label, [x + 16, y + 14, 310, 20], 15, { fills: WHITE, style: { fontFamily: "Roboto", fontWeight: 500, fontSize: 15, textAlignHorizontal: "CENTER" } })], { fills: GREEN, cornerRadius: 8, ...extra });
const field = (id: string, label: string, example: string, [x, y]: [number, number]): Layer =>
  frame(id, `Champ ${label}`, [x, y, 342, 72], [
    text(`${id}1`, "Libellé", label, [x, y, 342, 20], 14),
    frame(`${id}2`, "Input", [x, y + 24, 342, 48], [text(`${id}3`, "Placeholder", example, [x + 12, y + 38, 318, 20])], { fills: WHITE, strokes: LINE, strokeWeight: 1 }),
  ]);
const card = (id: string, name: string, price: string, [x, y]: [number, number], extra = {}): Layer =>
  frame(id, "Carte plante", [x, y, 342, 72], [text(`${id}1`, "Nom", name, [x + 12, y + 12, 300, 22], 16), text(`${id}2`, "Prix", price, [x + 12, y + 40, 300, 20], 14)], { fills: WHITE, cornerRadius: 8, ...extra });
const menu = (id: string, x: number): Layer =>
  frame(id, "Tab bar", [x, 764, 390, 80], [
    frame(`${id}1`, "Onglet Boutique", [x, 764, 195, 80], [text(`${id}2`, "Libellé", "Boutique", [x + 60, 794, 80, 20], 14)], to("2:1")),
    frame(`${id}3`, "Onglet Panier", [x + 195, 764, 195, 80], [text(`${id}4`, "Libellé", "Panier", [x + 260, 794, 80, 20], 14)], to("4:1")),
  ], { fills: WHITE });
const screen = (id: string, name: string, x: number, children: Layer[]): Layer => frame(id, name, [x, 0, 390, 844], children, { fills: colour(0.96, 0.97, 0.96), clipsContent: true });

const SCREENS = [
  screen("1:1", "Connexion", 0, [
    text("1:2", "Titre", "Bienvenue à la pépinière", [24, 80, 342, 34], 24),
    field("1:3", "E-mail *", "nom@exemple.fr", [24, 140]),
    field("1:4", "Mot de passe *", "••••••••", [24, 240]),
    button("1:5", "Se connecter", [24, 360], to("2:1")),
  ]),
  screen("2:1", "Boutique", 500, [
    text("2:2", "Titre", "Nos plantes", [524, 40, 342, 34], 24),
    field("2:3", "Rechercher", "Rechercher une plante", [524, 90]),
    frame("2:4", "Liste", [524, 190, 342, 240], [
      card("2:5", "Fougère de Boston", "12 €", [524, 190], to("3:1")),
      card("2:6", "Cactus cierge", "8 €", [524, 274], to("3:1")),
      card("2:7", "Olivier nain", "40 €", [524, 358], to("3:1")),
    ], { layoutMode: "VERTICAL", itemSpacing: 12 }),
    menu("2:8", 500),
  ]),
  screen("3:1", "Fiche plante", 1000, [
    text("3:2", "Nom", "Fougère de Boston", [1024, 80, 342, 34], 24),
    text("3:3", "Prix", "12 €", [1024, 130, 342, 24], 18),
    button("3:4", "Ajouter au panier", [1024, 200], to("4:1")),
    text("3:5", "Retour", "Retour", [1024, 280, 100, 20], 15, { interactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }] }),
  ]),
  screen("4:1", "Panier", 1500, [
    text("4:2", "Titre", "Votre panier", [1524, 40, 342, 34], 24),
    frame("4:4", "Liste", [1524, 100, 342, 156], [card("4:5", "Fougère de Boston", "12 €", [1524, 100]), card("4:6", "Cactus cierge", "8 €", [1524, 184])], { layoutMode: "VERTICAL", itemSpacing: 12 }),
    text("4:7", "Total", "Total : 20 €", [1524, 520, 342, 24], 18),
    button("4:8", "Commander", [1524, 580], to("5:1")),
    menu("4:9", 1500),
  ]),
  screen("5:1", "Commande confirmée", 2000, [
    text("5:2", "Titre", "Merci pour votre commande", [2024, 80, 342, 34], 24),
    button("5:3", "Revenir à la boutique", [2024, 160], to("2:1")),
  ]),
];

export const example = {
  format: "figma-rest-export", version: 1, name: "Pépinière", source: { fileKey: "pepiniere", fileName: "Pépinière" },
  nodes: Object.fromEntries(SCREENS.map((item) => [item.id, { document: item, components: {}, componentSets: {}, styles: {} }])),
};
