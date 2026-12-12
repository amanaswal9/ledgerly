// Entry point: sets the theme, then draws the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/app";
import { applyTheme, storedTheme } from "@/app/preferences";
import { trackVisibleHeight } from "@/lib/visible-height";
import "@/styles/index.css";

// Set the colour scheme before the first paint so there is no flash.
applyTheme(storedTheme());
trackVisibleHeight();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
