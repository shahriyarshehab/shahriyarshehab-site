import { cp, copyFile, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const outputRoot = resolve(projectRoot, "dist");

await rm(outputRoot, { recursive: true, force: true });
await mkdir(resolve(outputRoot, "assets/css"), { recursive: true });
await mkdir(resolve(outputRoot, "admin"), { recursive: true });

for (const file of ["index.html", "script.js", "CNAME"]) {
  await copyFile(resolve(projectRoot, file), resolve(outputRoot, file));
}

for (const directory of ["assets", "content"]) {
  await cp(resolve(projectRoot, directory), resolve(outputRoot, directory), { recursive: true });
}

for (const file of ["index.html", "admin.js", "settings.js"]) {
  await copyFile(resolve(projectRoot, "admin", file), resolve(outputRoot, "admin", file));
}
