// A small window that stays on top of the others.
import { useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inApp } from "./api";
import { Glass } from "./App";
import { Cover, IconButton } from "./bits";
import { Buttons, Seek } from "./Player";
import { useRooms } from "./Speaker";
import { Melting } from "./melt";
import { idOf, useShown } from "./scene";
import { use } from "./store";

export function Mini() {
  const box = useRef<HTMLDivElement>(null), n = useShown(), room = useRooms().room(use((s) => s.zone));
  return (
    <>
      <Glass />
      <div className="mini" ref={box} data-tauri-drag-region>
        <Cover k={n?.image_key} size={108} now />
        <Melting k={idOf(n)} box={() => box.current} />
        <div data-tauri-drag-region>
          <p data-melt={idOf(n)} data-tauri-drag-region><b data-tauri-drag-region>{n?.two_line.line1 ?? "Nothing playing"}</b><small data-tauri-drag-region>{n?.two_line.line2 ?? room}</small></p>
          <Buttons />
          <Seek />
        </div>
        <IconButton icon="expand" label="Back to the big window" size={16} onClick={() => inApp && invoke("mini", { on: false })} />
      </div>
    </>
  );
}
