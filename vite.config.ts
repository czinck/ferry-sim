import { defineConfig } from "vite";

// GitHub Pages serves a project site from https://<user>.github.io/<repo>/, so
// asset URLs must be prefixed with "/<repo>/". In CI we derive that from the
// repository name automatically; locally (dev and plain builds) we serve from
// root. This keeps the repo renameable without touching config.
const repo = process.env.GITHUB_REPOSITORY?.split("/")[1];

export default defineConfig({
  base: process.env.GITHUB_ACTIONS && repo ? `/${repo}/` : "/",
});
