/** Un écran entier : ses calques, son défilement et ses barres fixes. */
import type { ReactNode } from "react";
import { DeducedScreen } from "../DeducedScreen";
import type { Bar } from "../motion";
import { contentHeight } from "../nodes";
import type { Screen } from "../types";
import { screenActions } from "./actions";
import { screenBase } from "./base";
import { screenData } from "./data";
import { screenDrag } from "./drag";
import type { PlayerEnv } from "./env";
import { screenHandlers } from "./handlers";
import { nodeLayer } from "./nodeLayer";
import { screenRules } from "./rules";
import { screenTexts } from "./texts";

/** Everything that draws and runs one screen: the current one, or the one open over it. */
export function renderScreen(env: PlayerEnv, screen: Screen, over = false) {
  const s = screenActions(screenDrag(screenHandlers(screenTexts(screenRules(screenData(screenBase(env, screen, over)))))));
  const { model, state, editing, height, scrolls, go, back, pull, whole, behaviors } = s;
  const bars: Bar[] = [];
  const renderNode = nodeLayer(s, bars);

  const draw = (): ReactNode => {
    const root = screen.root;
    const content = root
      ? renderNode(whole && !root.scroll ? { ...root, style: { ...root.style, minHeight: `${Math.max(height!, contentHeight(root, screen.height))}px` } } : root, { key: "" })
      : <DeducedScreen screen={whole ? { ...screen, height: height! } : screen} model={model} onGo={go} onBack={back} canGoBack={state.history.length > 0} />;
    const scroll = root?.scroll ?? (whole ? "vertical" : undefined);
    if (!scroll) return content;
    return (
      <div style={{ position: "relative", width: screen.width, height: whole ? height! : screen.height, overflow: "hidden" }}>
        {whole && pull.sign}
        <div
          {...(whole ? pull.handlers(Object.keys(behaviors.tables ?? {}).length + Object.keys(behaviors.lists ?? {}).length > 0) : {})}
          ref={(element) => {
            if (!element || element.dataset.placed) return;
            element.dataset.placed = "1";
            element.scrollTop = scrolls.current.get(screen.id) ?? 0;
          }}
          onScroll={over || editing ? undefined : (event) => { if (event.target === event.currentTarget) scrolls.current.set(screen.id, event.currentTarget.scrollTop); }}
          style={{ width: "100%", height: "100%", overscrollBehavior: whole ? "contain" : undefined, overflowY: scroll === "horizontal" ? "hidden" : "auto", overflowX: scroll === "vertical" ? "hidden" : "auto" }}
        >
          {content}
        </div>
        {(over || editing) && bars.map((bar) => <div key={bar.key + ":fixed"} style={{ ...bar.style, zIndex: 5 }}>{bar.node}</div>)}
      </div>
    );
  };
  return { draw, bars };
}
