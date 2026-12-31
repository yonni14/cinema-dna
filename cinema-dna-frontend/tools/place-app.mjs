// Build step: the GitHub web uploader can only write at the repo root, so on this
// branch the canonical App.jsx and engine.js live at ../. Copy them into src/
// before the build. On main those files do not exist and this is a no-op.
import { copyFileSync, existsSync } from "node:fs";

for (const name of ["App.jsx", "engine.js"]) {
  if (existsSync(`../${name}`)) copyFileSync(`../${name}`, `src/${name}`);
}
