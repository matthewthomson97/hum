import { expect, test } from "vitest";
import ts from "typescript";

// hum is one app for Windows and the Mac. Words that only fit one of them come from platform.ts.
test("text on the screens fits both Windows and a Mac", () => {
  const files = import.meta.glob("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  const found: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    if (/platform\.ts$|releaseNotes|\.test\.ts$/.test(name)) continue;
    // Most files have none of it, and reading them properly takes a while.
    if (!/\bPC\b|Ctrl\b|raphics card|by the clock|Task Manager|Windows/.test(text)) continue;
    const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const look = (n: ts.Node) => {
      if ((ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && /\bPC\b|\bCtrl\b|raphics card|by the clock|Task Manager|\bWindows\b/.test(n.text)) {
        // A choice between the two is fine.
        let up: ts.Node | undefined = n;
        while (up && !(ts.isConditionalExpression(up) && up.condition.getText() === "mac")) up = up.parent;
        if (!up) found.push(`${name}: ${n.text.trim()}`);
      }
      ts.forEachChild(n, look);
    };
    look(file);
  }
  expect(found, "use PC, CTRL, CARD, TRAY, MONITOR or SYSTEM from platform.ts, or mac ? … : …").toEqual([]);
});
