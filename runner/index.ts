import fs from "fs";
import path from "path";
import { BUILD_ARTIFACT_FILES, exec, type BuildManifest } from "../shared";
import type { PluginManifest } from "@placecharity/framework-types";

function checkEnv(name: string) {
  if (process.env[name] == null) {
    console.error(`Missing environment variable ${name}`);
    process.exit(1);
  }

  return process.env[name];
}

const manifestsPath = checkEnv("PLUGIN_MANIFESTS_PATH");
const distPath = checkEnv("PLUGIN_DIST_PATH");
const workPath = checkEnv("PLUGIN_WORK_PATH");

if (fs.existsSync(workPath)) fs.rmSync(workPath, { recursive: true });
fs.mkdirSync(workPath);

const changedPath = path.join(workPath, "changed");
if (fs.existsSync(changedPath)) fs.rmSync(changedPath, { recursive: true });
fs.mkdirSync(changedPath);

const manifests: Record<string, BuildManifest> = {};
for (const file of fs.readdirSync(manifestsPath)) {
  if (!file.endsWith(".json")) continue;
  const name = file.replace(/\.json$/, "");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(manifestsPath, file), "utf8")
  );
  manifests[name] = manifest;
}

const stateStrFile = path.join(workPath, "state.md");
const stateFile = path.join(distPath, "state.json");
const state: Record<string, BuildManifest> = fs.existsSync(stateFile)
  ? JSON.parse(fs.readFileSync(stateFile, "utf8"))
  : {};

const changed: Record<string, BuildManifest> = {};
const deleted = [];

for (const name in manifests) {
  const manifest = manifests[name]!;
  const old = state[name];

  // TODO: this is probably not that good of a check
  if (!manifest.repo.startsWith("https:")) {
    throw new Error("Only HTTPS Git urls are supported for repositories");
  }

  if (old == null || old.commit !== manifest.commit) {
    changed[name] = manifest;
  }
}

for (const name in state) {
  if (manifests[name] == null) {
    deleted.push(name);
  }
}

console.log("Changed:", changed);
console.log("Deleted:", deleted);

if (Object.keys(changed).length === 0 && deleted.length === 0) {
  console.log("No changes");
}

async function run(plugin: string, manifest: BuildManifest) {
  const pluginWorkPath = path.join(workPath, plugin);
  const pluginArtifactPath = path.join(pluginWorkPath, "artifact");
  fs.mkdirSync(pluginArtifactPath, { recursive: true });

  const pluginBuildManifestPath = path.join(
    pluginWorkPath,
    "buildManifest.json"
  );
  fs.writeFileSync(pluginBuildManifestPath, JSON.stringify(manifest));

  // TODO: run this without network access?
  await exec("docker", [
    "run",
    "--rm",
    "-v",
    `${pluginArtifactPath}:/work/artifact`,
    "-v",
    `${pluginBuildManifestPath}:/work/buildManifest.json`,
    "-e",
    `PLUGIN_ID=${plugin}`,
    "placecharity/framework-plugins-runner:latest",
  ]);

  for (const file of BUILD_ARTIFACT_FILES) {
    const artifactOutFile = path.join(pluginArtifactPath, file);
    if (!fs.existsSync(artifactOutFile)) {
      console.error(`Artifact file ${artifactOutFile} not found`);
      process.exit(1);
    }

    const distPluginPath = path.join(distPath, "plugins", plugin);
    fs.mkdirSync(distPluginPath, { recursive: true });

    fs.copyFileSync(artifactOutFile, path.join(distPluginPath, file));

    const changedPluginPath = path.join(changedPath, plugin);
    fs.mkdirSync(changedPluginPath, { recursive: true });

    fs.copyFileSync(artifactOutFile, path.join(changedPluginPath, file));
  }
  state[plugin] = manifest;
}

const stateBak = { ...state };

for (const name in changed) {
  console.log(`Running ${name}`);
  // TODO: post about failed builds here?
  await run(name, changed[name]!);
}

for (const name of deleted) {
  console.log(`Deleting ${name}`);
  const asarPath = path.join(distPath, name + ".asar");
  if (fs.existsSync(asarPath)) fs.rmSync(asarPath);
  delete state[name];
}

let stateStr = "# Plugins state\n\n";

for (const name in changed) {
  const oldCommit = stateBak[name]?.commit ?? "none";
  const newCommit = changed[name]!.commit;

  let oldCommitStr = oldCommit;
  let newCommitStr = newCommit;
  let diffStr = null;

  // Flawed, but w/e
  if (changed[name]!.repo.startsWith("https://github.com/")) {
    const repoUrl = changed[name]!.repo.replace(".git", "");

    if (oldCommit !== "none") {
      const oldCommitUrl = `${repoUrl}/commit/${oldCommit}`;
      oldCommitStr = `[${oldCommit}](${oldCommitUrl})`;
    }

    const newCommitUrl = `${repoUrl}/commit/${newCommit}`;
    newCommitStr = `[${newCommit}](${newCommitUrl})`;

    const diffUrl =
      oldCommit === "none"
        ? `${repoUrl}/tree/${newCommit}`
        : `${repoUrl}/compare/${oldCommit}...${newCommit}`;
    diffStr = `[Diff](${diffUrl})`;
  }

  let msg = `## ${name}\n\n- Repository: <${
    changed[name]!.repo
  }>\n- Old commit: ${oldCommitStr}\n- New commit: ${newCommitStr}`;
  if (diffStr != null) {
    msg += `\n- ${diffStr}`;
  }

  msg += "\n\n";
  console.log(msg);

  stateStr += msg;
}

for (const name of deleted) {
  const oldCommit = stateBak[name]?.commit ?? "none";
  let oldCommitStr = oldCommit;

  const repo = stateBak[name]?.repo ?? "unknown";

  if (repo.startsWith("https://github.com/")) {
    const repoUrl = repo.replace(".git", "");
    const oldCommitUrl = `${repoUrl}/commit/${oldCommit}`;
    oldCommitStr = `[${oldCommit}](${oldCommitUrl})`;
  }

  const msg = `## ${name}\n\n- Repository: <${repo}>\n- Old commit: ${oldCommitStr}\n- Deleted\n\n`;
  console.log(msg);
  stateStr += msg;
}

const plugins: (PluginManifest & { path: string })[] = [];
for (const id in state) {
  const pluginDir = path.join(distPath, "plugins", id);
  if (!fs.existsSync(pluginDir)) continue;

  const manifest: PluginManifest = JSON.parse(
    fs.readFileSync(path.join(pluginDir, "manifest.json"), "utf-8")
  );

  plugins.push({ ...manifest, path: "/plugins/" + id + "/" });
}

fs.writeFileSync(
  path.join(distPath, "plugins.json"),
  JSON.stringify(plugins, null, 2)
);
fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
fs.writeFileSync(stateStrFile, stateStr.trim() + "\n");
