import { newReservationToken } from "./translationOutputs";

// Temporary runs, input snapshots and resumable segments belong to a
// single profile. Other Zotero instances can share the OS temp directory.
// Never infer ownership of older, unscoped jobs or of the engine's cache.
function tempRoot() {
  const profile = PathUtils.localProfileDir || PathUtils.profileDir;
  if (!profile) throw new Error("Cannot identify the current Zotero profile");
  return PathUtils.join(profile, "aidea-translate-tmp");
}

async function privateTempRoot() {
  const root = tempRoot();
  await IOUtils.makeDirectory(root, {
    permissions: 0o700,
    ignoreExisting: true,
  });
  if (localFile(root).isSymlink())
    throw new Error("Invalid translation temp directory");
  return root;
}

export async function createRunDirectory() {
  return IOUtils.createUniqueDirectory(await privateTempRoot(), "run", 0o700);
}

// Input copying can begin before the job acquires the engine.
const liveInputs = new Set<string>();
export async function createInputDirectory() {
  const dir = await IOUtils.createUniqueDirectory(
    await privateTempRoot(),
    "input",
    0o700,
  );
  liveInputs.add(dir);
  return {
    dir,
    async dispose() {
      try {
        await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true });
      } catch (err) {
        Zotero.logError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        liveInputs.delete(dir);
      }
    },
  };
}

const ACTIVE_JOB_LOCK_MAX_AGE_MS = 12 * 60 * 60 * 1000;

async function isActiveJobDirectory(jobDir: string): Promise<boolean> {
  const lockPath = PathUtils.join(jobDir, "running.lock");
  try {
    if (!(await IOUtils.exists(lockPath))) return false;
    const text = await IOUtils.readUTF8(lockPath);
    const data = JSON.parse(text) as { startedAt?: unknown };
    const startedAt = typeof data.startedAt === "number" ? data.startedAt : 0;
    if (!Number.isFinite(startedAt) || startedAt <= 0) return true;
    return Date.now() - startedAt < ACTIVE_JOB_LOCK_MAX_AGE_MS;
  } catch {
    return true;
  }
}

export async function clearTranslateTempCache() {
  const root = tempRoot();
  let removed = 0;
  let skippedRunning = 0;
  if (!(await IOUtils.exists(root))) return { removed, skippedRunning };
  if (localFile(root).isSymlink())
    throw new Error("Invalid translation temp directory");
  for (const path of await IOUtils.getChildren(root)) {
    if (
      PathUtils.parent(path) !== root ||
      !/^(?:(?:run|input)(?:-?\d+)?|resume-[a-f0-9]{32})$/.test(
        PathUtils.filename(path),
      )
    )
      continue;
    const file = localFile(path);
    if (file.isSymlink() || !file.isDirectory()) continue;
    if (liveInputs.has(path) || (await isActiveJobDirectory(path))) {
      skippedRunning++;
      continue;
    }
    // Do not report success when the host refused to remove a job.
    await IOUtils.remove(path, { recursive: true, ignoreAbsent: true });
    removed++;
  }
  return { removed, skippedRunning };
}

/** In-memory task handles only. Never trust a checkpoint path restored
 * from preferences. The bridge creates the directory with mode 0700. */
export function createSegmentCheckpoint() {
  const dir = PathUtils.join(tempRoot(), "resume-" + newReservationToken());
  return {
    dir,
    async dispose() {
      await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true }).catch(
        () => {},
      );
    },
  };
}

/* Retained output lives in the profile rather than the OS temporary directory:
 * failed deliveries must remain available after restarting Zotero. */
function workspaceRoot(): string {
  return PathUtils.join(PathUtils.profileDir, "aidea-translation-deliveries");
}

function localFile(path: string) {
  return Zotero.File.pathToFile(path);
}

export async function createQueueWorkspace(): Promise<string> {
  const root = workspaceRoot();
  await IOUtils.makeDirectory(root, {
    ignoreExisting: true,
    permissions: 0o700,
  });
  if (localFile(root).isSymlink())
    throw new Error("Invalid translation workspace");
  return IOUtils.createUniqueDirectory(root, "job", 0o700);
}

export async function validateQueueWorkspace(
  dir: string,
  files: string[],
): Promise<boolean> {
  try {
    const root = workspaceRoot();
    if (
      PathUtils.parent(dir) !== root ||
      !/^job(?:-?\d+)?$/.test(PathUtils.filename(dir)) ||
      localFile(root).isSymlink()
    )
      return false;
    const directory = localFile(dir);
    if (directory.isSymlink() || !directory.isDirectory()) return false;
    for (const path of files) {
      if (
        PathUtils.parent(path) !== dir ||
        !/(?:\.pdf|\.glossary\.csv)$/i.test(PathUtils.filename(path))
      )
        return false;
      const file = localFile(path);
      if (file.isSymlink() || !file.isFile() || file.fileSize <= 0)
        return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function cleanQueueWorkspace(
  dir: string,
  filed?: string[],
): Promise<boolean> {
  try {
    if (!(await validateQueueWorkspace(dir, filed || []))) return true;
    if (filed) {
      for (const path of new Set(filed))
        await IOUtils.remove(path, { ignoreAbsent: true });
      if ((await IOUtils.getChildren(dir)).length) return true; // e.g. a glossary
    }
    await IOUtils.remove(dir, { recursive: !filed, ignoreAbsent: true });
    return false;
  } catch {
    return true;
  }
}
