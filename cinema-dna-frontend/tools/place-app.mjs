// Build step: the GitHub web uploader can only write at the repo root, so the
// canonical App.jsx lives at ../App.jsx on this branch. Copy it into src/
// before the build. On main there is no ../App.jsx and this is a no-op.
import { copyFileSync, existsSync } from "node:fs";

if (existsSync("../App.jsx")) copyFileSync("../App.jsx", "src/App.jsx");
