import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./index.css";
import App from "./App.tsx";
import BbbPage from "./BbbPage.tsx";
import GamesPage from "./games/GamesPage.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/bbb" element={<BbbPage />} />
        <Route path="/games/*" element={<GamesPage />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>
);
