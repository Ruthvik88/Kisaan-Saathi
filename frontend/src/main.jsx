import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import { LanguageProvider } from "./i18n/LanguageContext.jsx";
// Self-hosted fonts (no Google Fonts request). unicode-range means each
// script's file downloads only when text in that script is on screen.
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/noto-sans-telugu";
import "@fontsource-variable/noto-sans-devanagari";
import "@fontsource-variable/noto-sans-kannada";
import "@fontsource-variable/noto-sans-tamil";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>
);
