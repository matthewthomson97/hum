// A small window that stays on top of the others.
import { invoke } from "@tauri-apps/api/core";
import { inApp } from "./api";
import { Glass } from "./App";
import { Cover, IconButton } from "./bits";
import { Buttons, Seek } from "./Player";
import { useRooms } from "./Speaker";
import { use } from "./store";

export function Mini() {
  const n = use((s) => s.zone?.now_playing), room = useRooms().room(use((s) => s.zone));
  return (
    <>
      <Glass />
      <div className="mini" data-tauri-drag-region>
        <Cover k={n?.image_key} size={108} />
        <div data-tauri-drag-region>
          <p data-tauri-drag-region><b data-tauri-drag-region>{n?.two_line.line1 ?? "Nothing playing"}</b><small data-tauri-drag-region>{n?.two_line.line2 ?? room}</small></p>
          <Buttons />
          <Seek />
        </div>
        <IconButton icon="expand" label="Back to the big window" size={16} onClick={() => inApp && invoke("mini", { on: false })} />
      </div>
    </>
  );
}
