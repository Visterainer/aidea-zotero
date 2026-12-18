import { assert } from "chai";
import { promises as fs, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename, dirname } from "node:path";
import {
  clearTranslateTempCache,
  createInputDirectory,
  createRunDirectory,
  createSegmentCheckpoint,
} from "../../src/modules/pdfTranslator/queueWorkspace";

describe("translation temporary files", function () {
  const g = globalThis as any;
  let old: Record<string, unknown>, home: string, profile: string;
  let denyRemoval = false;

  beforeEach(async function () {
    home = await fs.mkdtemp(join(tmpdir(), "aidea-temp-"));
    profile = join(home, "A");
    denyRemoval = false;
    old = { Zotero: g.Zotero, IOUtils: g.IOUtils, PathUtils: g.PathUtils };
    g.PathUtils = {
      get localProfileDir() {
        return profile;
      },
      join,
      filename: basename,
      parent: dirname,
      tempDir: home,
    };
    g.Zotero = {
      File: {
        pathToFile: (p: string) => ({
          isSymlink: () => lstatSync(p).isSymbolicLink(),
          isDirectory: () => lstatSync(p).isDirectory(),
        }),
      },
    };
    g.IOUtils = {
      makeDirectory: (p: string) => fs.mkdir(p, { recursive: true }),
      createUniqueDirectory: async (root: string, prefix: string) => {
        let suffix = 0;
        for (;;) {
          const p = join(root, prefix + (suffix ? "-" + suffix : ""));
          try {
            await fs.mkdir(p);
            return p;
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
            suffix++;
          }
        }
      },
      exists: (p: string) =>
        fs.access(p).then(
          () => true,
          () => false,
        ),
      readUTF8: (p: string) => fs.readFile(p, "utf8"),
      getChildren: async (p: string) =>
        (await fs.readdir(p)).map((n) => join(p, n)),
      remove: async (p: string) => {
        if (denyRemoval) throw new Error("denied");
        await fs.rm(p, { recursive: true, force: true });
      },
    };
  });

  afterEach(async function () {
    Object.assign(g, old);
    await fs.rm(home, { recursive: true, force: true });
  });

  it("only clears this profile's idle runs and checkpoints, never pinned inputs, symlinks or deliveries", async function () {
    const a = await createRunDirectory();
    const current = await createRunDirectory();
    const input = await createInputDirectory();
    const checkpoint = createSegmentCheckpoint();
    const pending = join(profile, "aidea-translation-deliveries", "job");
    const legacy = join(home, "aidea-translate", "jobs", "run");
    const unknown = join(dirname(a), "manual");
    for (const p of [checkpoint.dir, pending, legacy, unknown])
      await fs.mkdir(p, { recursive: true });
    await fs.writeFile(
      join(current, "running.lock"),
      JSON.stringify({ startedAt: Date.now() }),
    );
    profile = join(home, "B");
    const b = await createRunDirectory();
    profile = join(home, "A");
    const linked = join(dirname(a), "run-99");
    await fs.symlink(b, linked, "junction");
    assert.deepEqual(await clearTranslateTempCache(), {
      removed: 2,
      skippedRunning: 2,
    });
    for (const p of [a, checkpoint.dir])
      assert.isFalse(await g.IOUtils.exists(p));
    for (const p of [linked, b, current, input.dir, pending, legacy, unknown])
      assert.isTrue(await g.IOUtils.exists(p));
    await input.dispose();
    assert.isFalse(await g.IOUtils.exists(input.dir));
    await fs.unlink(join(current, "running.lock"));
    assert.deepEqual(await clearTranslateTempCache(), {
      removed: 1,
      skippedRunning: 0,
    });
  });

  it("reports a denied cleanup and leaves the files for another attempt", async function () {
    const dir = await createRunDirectory();
    denyRemoval = true;
    assert.equal(
      await clearTranslateTempCache().then(
        () => "",
        (e) => e.message,
      ),
      "denied",
    );
    assert.isTrue(await g.IOUtils.exists(dir));
    denyRemoval = false;
    assert.equal((await clearTranslateTempCache()).removed, 1);
  });
});
