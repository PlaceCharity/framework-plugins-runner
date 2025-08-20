import fs from "fs";
import path from "path";
import { BUILD_ARTIFACT_FILES, exec, type BuildManifest } from "../shared";

const workPath = "/work";
if (!fs.existsSync(workPath)) fs.mkdirSync(workPath);

const gitPath = path.join(workPath, "git");
const artifactPath = path.join(workPath, "artifact");

const manifestPath = path.join(workPath, "buildManifest.json");
const manifest: BuildManifest = JSON.parse(
  fs.readFileSync(manifestPath, "utf8")
);

// Apply some common defaults
manifest.scripts ??= ["build"];
manifest.artifactDir ??= `dist/`;

// TODO: reuse clone for multiple extensions being updated at once
await exec("git", ["clone", manifest.repo, gitPath]);
await exec("git", ["checkout", manifest.commit], { cwd: gitPath });

// TODO: support for other package managers
await exec("bun", ["install", "--recursive"], { cwd: gitPath });
for (const script of manifest.scripts) {
  await exec("bun", ["run", script], { cwd: gitPath });
}

const artifactDir = path.join(gitPath, manifest.artifactDir);

for (const file of BUILD_ARTIFACT_FILES) {
  fs.copyFileSync(path.join(artifactDir, file), path.join(artifactPath, file));
}
