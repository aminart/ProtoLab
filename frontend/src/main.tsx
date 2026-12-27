import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "night-navy/theme-toggle";
import "./fonts.css";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
