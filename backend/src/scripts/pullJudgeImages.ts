import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";
import { LANGUAGES } from "../shared/languages.js";
import { dockerAvailable, ensureImage } from "../worker/docker.js";

const DEFAULT_PYTHON_IMAGE = "codeforge-python3-numpy:latest";
const DOCKER = process.env.DOCKER_PATH || "docker";

function buildDefaultPythonImage(): Promise<void> {
  const dockerfile = fileURLToPath(
    new URL("../../judge-images/python3-numpy.Dockerfile", import.meta.url),
  );
  const context = fileURLToPath(new URL("../../judge-images/", import.meta.url));

  return new Promise((resolve, reject) => {
    const child = spawn(
      DOCKER,
      ["build", "--tag", DEFAULT_PYTHON_IMAGE, "--file", dockerfile, context],
      { stdio: "inherit" },
    );
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Docker image build exited with status ${code}`));
    });
  });
}

// Prepare execution images after cloning or changing a JUDGE_IMAGE_* variable.
async function main(): Promise<void> {
  if (!(await dockerAvailable())) {
    console.error("Docker daemon is not reachable. Start Docker and retry.");
    process.exit(1);
  }

  if (env.judge.images.python3 === DEFAULT_PYTHON_IMAGE) {
    console.log(
      `Building ${DEFAULT_PYTHON_IMAGE} with Node.js, pinned NumPy, and Matplotlib runtime...`,
    );
    await buildDefaultPythonImage();
  }

  const images = [...new Set(LANGUAGES.map((definition) => definition.image))];
  let failures = 0;

  for (const image of images) {
    const ready = await ensureImage(image);
    console.log(`${ready ? "ok  " : "FAIL"} ${image}`);
    if (!ready) failures += 1;
  }

  if (failures > 0) {
    console.error(`${failures} image(s) could not be pulled.`);
    process.exit(1);
  }
  console.log("All judge images are ready.");
}

main().catch((err) => {
  console.error("Failed to prepare judge images:", err);
  process.exit(1);
});
