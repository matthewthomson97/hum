import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Mini } from "./Mini";
import { Popout } from "./Popout";
import { hideScrollbars } from "./scrollbars";
import { watchErrors } from "./details";
import { start } from "./store";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/dm-sans/800.css";
import "./glass.css";

watchErrors();
start();
hideScrollbars();
// The window draws its own menus.
addEventListener("contextmenu", (e) => !(e.target as Element).closest("input,textarea,pre") && e.preventDefault());
createRoot(document.getElementById("root")!).render(location.search === "?mini" ? <Mini /> : location.search === "?popout" ? <Popout /> : <App />);
