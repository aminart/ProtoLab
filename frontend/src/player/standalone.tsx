/** Point d'entrée de l'export HTML : le modèle figé est posé dans window.__PROTOLAB_MODEL__. */
import { createRoot } from "react-dom/client";
import roboto400 from "@fontsource/roboto/files/roboto-latin-400-normal.woff2?inline";
import roboto500 from "@fontsource/roboto/files/roboto-latin-500-normal.woff2?inline";
import roboto600 from "@fontsource/roboto/files/roboto-latin-600-normal.woff2?inline";
import roboto700 from "@fontsource/roboto/files/roboto-latin-700-normal.woff2?inline";
import { ParticipantTest, type ParticipantSetup } from "./ParticipantTest";
import { ReviewShell, type ReviewSetup } from "./ReviewShell";
import { TestShell } from "./TestShell";
import type { Model } from "./types";

declare global {
  interface Window {
    __PROTOLAB_MODEL__?: Model;
    /** In the file of a participant only. */
    __PROTOLAB_TEST__?: ParticipantSetup;
    /** In the file sent for comments only. */
    __PROTOLAB_REVIEW__?: ReviewSetup;
  }
}

// Roboto inside the file: the prototype looks the same offline, and asks nothing of Google Fonts.
for (const [weight, url] of [["400", roboto400], ["500", roboto500], ["600", roboto600], ["700", roboto700]]) {
  document.fonts.add(new FontFace("Roboto", `url(${url}) format("woff2")`, { weight }));
}

const container = document.getElementById("protolab-player");
const model = window.__PROTOLAB_MODEL__;
const setup = window.__PROTOLAB_TEST__;
const review = window.__PROTOLAB_REVIEW__;
if (container && model) {
  document.title = document.title || model.project;
  createRoot(container).render(setup ? <ParticipantTest model={model} setup={setup} /> : review ? <ReviewShell model={model} setup={review} /> : <TestShell model={model} />);
}
