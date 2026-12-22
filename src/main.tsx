import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Mini } from "./Mini";
import { start } from "./store";
import "./glass.css";

start();
// The window draws its own menus.
addEventListener("contextmenu", (e) => !(e.target as Element).closest("input,textarea,pre") && e.preventDefault());
createRoot(document.getElementById("root")!).render(location.search.includes("mini") ? <Mini /> : <App />);
