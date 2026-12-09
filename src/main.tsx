import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/anton";
import "@fontsource/inter";
import "@fontsource/jetbrains-mono";
import "@fontsource/ibm-plex-sans-thai";
import "./App.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
