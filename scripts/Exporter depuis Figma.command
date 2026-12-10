#!/bin/bash
# Export Figma pour ProtoLab : double-clic sur Mac.
cd "$(dirname "$0")"
echo "Export Figma pour ProtoLab"
echo "Collez le lien Figma : un écran ou une section (clic droit → Copier le lien), ou le lien du fichier puis le nom de la page."
read -r -p "Lien Figma : " LIEN
read -r -p "Nom de la page (Entrée si le lien vise un écran) : " PAGE
if [ -n "$PAGE" ]; then
  python3 export_figma.py "$LIEN" --page "$PAGE"
else
  python3 export_figma.py "$LIEN"
fi
read -r -p "Appuyez sur Entrée pour fermer."
