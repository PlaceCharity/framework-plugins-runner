import { spawn, type SpawnOptionsWithoutStdio } from "child_process";

export const BUILD_ARTIFACT_FILES = ["index.js", "manifest.json"];
export interface BuildManifest {
  repo: string;
  commit: string;
  scripts?: string[];
  artifactDir?: string;
}

export async function exec(
  cmd: string,
  args: string[],
  opts: SpawnOptionsWithoutStdio = {}
) {
  return await new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      ...opts,
      stdio: "inherit",
    });
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) {
        resolve(null);
      } else {
        reject(new Error(`Process exited with code ${code}`));
      }
    });
  });
}
