// Copies eval/results.json into public/ so the Results tab can load it.
import { copyFileSync, existsSync, rmSync } from "node:fs";

if (existsSync("eval/results.json")) {
  copyFileSync("eval/results.json", "public/results.json");
  console.log("copied eval/results.json -> public/results.json");
} else {
  rmSync("public/results.json", { force: true });
  console.log("no eval/results.json; the Results tab will say there are no results yet");
}
