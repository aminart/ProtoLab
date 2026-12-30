/** L’éditeur : choisir un élément au lieu de l’activer. */
import type { CSSProperties } from "react";
import type { PNode } from "../types";
import type { WithActions } from "./actions";

const SELECTED = "#4B5BEF";

/** In the editor: what is selected or under the pointer, and the click that selects. */
export function editMarks(s: WithActions) {
  const { selected, onSelect, editHover, setEditHover } = s;

  const editOutline = (id: string): CSSProperties =>
    selected === id
      ? { outline: `2px solid ${SELECTED}`, outlineOffset: 2 }
      : editHover === id
        ? { outline: `1px dashed ${SELECTED}`, outlineOffset: 2 }
        : {};

  const editHandlers = (target: PNode) => ({
    "data-pl-target": target.id,
    onClick: (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      onSelect?.(target);
    },
    onMouseOver: (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      setEditHover(target.id);
    },
  });

  const editRootHandlers = {
    onClick: () => onSelect?.(null),
    onMouseOver: () => setEditHover(null),
  };

  return { editOutline, editHandlers, editRootHandlers };
}
