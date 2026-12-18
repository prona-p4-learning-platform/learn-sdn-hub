import * as monaco from "monaco-editor";
import Editor, { loader } from "@monaco-editor/react";

// Make @monaco-editor/react use the bundled monaco-editor. Without this call its loader
// downloads Monaco from cdn.jsdelivr.net at runtime (third-party code in our origin,
// no internet = no editor, second Monaco version).
loader.config({ monaco });

export { monaco, Editor };
