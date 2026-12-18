import { assert } from "chai";
import {
  BUNDLED_ENV_MANIFEST,
  BUNDLED_ENV_REQUIREMENTS,
} from "../../src/modules/pdfTranslator/bundledEnvironment";

const isWindows = process.platform === "win32";

describe("translation environment updater", function () {
  let inspect: typeof import("../../src/modules/pdfTranslator/translationEnvUpdater").inspectTranslationEnvironment;
  let installOrUpdate: typeof import("../../src/modules/pdfTranslator/translationEnvUpdater").installOrUpdateTranslationEnvironment;
  const original: Record<string, unknown> = {};
  const prefs = new Map<string, string>();
  const files = new Map<string, string>();
  const removed: string[] = [];
  let children: string[] = [];
  let installSucceeds = false;
  let failingSource = "";
  let probeOutput = "";
  const pyRelativePath = isWindows ? "Scripts/python.exe" : "bin/python";
  const cliRelativePath = isWindows
    ? "Scripts/pdf2zh_next.exe"
    : "bin/pdf2zh_next";
  const resourceRoot = "jar:file:///addons/aidea@visterainer.xpi!/";
  const probeSource = "# UTF-8\nprint('روش پژوهش')\n";
  const probeDirs: string[] = [];
  let probeFails = false;
  const syncs: { mirror: string; pythonMirror: boolean; hashes: boolean }[] =
    [];
  const layoutChecks: { python: string; path: string }[] = [];
  let createdVenv = false;

  function simulateCommand(
    args: string[],
    exe: string,
    mirror: string,
    pythonMirror: boolean,
  ): number {
    if (args.includes("venv")) createdVenv = true;
    if (args.includes("sync")) {
      syncs.push({
        mirror,
        pythonMirror,
        hashes: args.includes("--require-hashes"),
      });
      return !installSucceeds ||
        failingSource === (mirror ? "mirror" : "official")
        ? 1
        : 0;
    }
    if (args[0] === "-I") {
      assert.lengthOf(args, 2);
      assert.equal(files.get(args[1]), probeSource);
      layoutChecks.push({ python: exe, path: args[1] });
      return probeFails ? 1 : 0;
    }
    return 0;
  }
  const oldDir = "/tmp/aidea-test-profile/aidea-translate-env-v2-r0-old";

  before(async function () {
    for (const name of [
      "Zotero",
      "IOUtils",
      "PathUtils",
      "Components",
      "fetch",
      "ztoolkit",
      "rootURI",
      "ChromeUtils",
    ]) {
      original[name] = (globalThis as any)[name];
    }
    (globalThis as any).rootURI = resourceRoot;
    (globalThis as any).Zotero = {
      isWin: isWindows,
      isMac: !isWindows,
      Profile: { dir: "/tmp/aidea-test-profile" },
      DataDirectory: { dir: "/tmp/aidea-test-data" },
      File: {
        getResourceAsync: async (url: string) => {
          assert.equal(url, resourceRoot + "scripts/aidea_verify_layout.py");
          return probeSource;
        },
      },
      Prefs: {
        get(key: string) {
          return prefs.get(key) || "";
        },
        set(key: string, value: string) {
          prefs.set(key, value);
        },
      },
    };
    (globalThis as any).PathUtils = {
      join: (...parts: string[]) => parts.join("/"),
      tempDir: "/tmp",
    };
    (globalThis as any).IOUtils = {
      exists: async (path: string) =>
        files.has(path) ||
        path === "/tmp/aidea-test-home/.local/bin/uv" ||
        path === "C:\\tools\\uv.exe" ||
        (installSucceeds &&
          (path.endsWith("/" + pyRelativePath) ||
            path.endsWith("/" + cliRelativePath))),
      getChildren: async () => children,
      createUniqueDirectory: async (parent: string, prefix: string) => {
        const dir = `${parent}/${prefix}-${probeDirs.length}`;
        probeDirs.push(dir);
        return dir;
      },
      read: async () => new Uint8Array(isWindows ? [77, 90] : [35, 33]),
      readUTF8: async (path: string) => files.get(path) || "",
      writeUTF8: async (path: string, contents: string) => {
        files.set(path, contents);
      },
      remove: async (path: string) => {
        removed.push(path);
        files.delete(path);
      },
    };
    (globalThis as any).Components = {
      interfaces: { nsIFile: {}, nsIProcess: {}, nsIEnvironment: {} },
      classes: {
        "@mozilla.org/process/environment;1": {
          getService: () => ({
            get: (name: string) => {
              if (name === "HOME") return "/tmp/aidea-test-home";
              if (isWindows && name === "UV_INSTALL_DIR") return "C:\\tools";
              if (name === "PROCESSOR_ARCHITECTURE") return probeOutput;
              return "";
            },
          }),
        },
        "@mozilla.org/file/local;1": {
          createInstance: () => ({
            path: "",
            initWithPath(path: string) {
              this.path = path;
            },
          }),
        },
        "@mozilla.org/process/util;1": {
          createInstance: () => ({
            path: "",
            exitValue: 0,
            init(file: { path: string }) {
              this.path = file.path;
            },
            runAsync(
              args: string[],
              _count: number,
              observer: { observe: (subject: null, topic: string) => void },
            ) {
              const script = files.get(args[0]) || "";
              const log = script.match(/2>["']([^"']+)["']/)?.[1];
              if (log && script.includes("uname -m"))
                files.set(log, probeOutput);
              // These checks inspect the simple quoted path and flag arguments used by uv and the layout probe.
              const command =
                script.split("\n").find((line) => line.startsWith("'")) || "";
              const [exe, ...argv] = Array.from(
                command.matchAll(/'([^']*)'/g),
                (match) => match[1],
              );
              // stderr redirection is appended after the command, not passed as an argument.
              if (log && argv.at(-1) === log) argv.pop();
              this.exitValue = simulateCommand(
                argv,
                exe,
                script.match(/UV_DEFAULT_INDEX='([^']+)'/)?.[1] || "",
                script.includes("UV_PYTHON_INSTALL_MIRROR="),
              );
              observer.observe(null, "process-finished");
            },
          }),
        },
      },
    };
    (globalThis as any).ChromeUtils = {
      importESModule: () => ({
        Subprocess: {
          call: async ({
            command,
            arguments: args,
            environment,
          }: {
            command: string;
            arguments: string[];
            environment?: Record<string, string>;
          }) => {
            const exitCode = simulateCommand(
              args,
              command,
              environment?.UV_DEFAULT_INDEX || "",
              !!environment?.UV_PYTHON_INSTALL_MIRROR,
            );
            return {
              stdin: { close: async () => {} },
              stdout: { read: async () => new ArrayBuffer(0) },
              stderr: { read: async () => new ArrayBuffer(0) },
              wait: async () => ({ exitCode }),
            };
          },
        },
      }),
    };
    (globalThis as any).fetch = async () => {
      throw new Error("offline");
    };
    const AbortControllerCtor = globalThis.AbortController;
    (globalThis as any).ztoolkit = {
      getGlobal: (name: string) =>
        name === "AbortController"
          ? AbortControllerCtor
          : name === "fetch"
            ? (globalThis as any).fetch
            : undefined,
    };
    const module =
      await import("../../src/modules/pdfTranslator/translationEnvUpdater");
    inspect = module.inspectTranslationEnvironment;
    installOrUpdate = module.installOrUpdateTranslationEnvironment;
  });

  after(function () {
    for (const [name, value] of Object.entries(original)) {
      (globalThis as any)[name] = value;
    }
  });

  beforeEach(function () {
    prefs.clear();
    files.clear();
    removed.length = 0;
    children = [];
    installSucceeds = false;
    failingSource = "";
    probeOutput = "";
    probeDirs.length = 0;
    probeFails = false;
    (globalThis as any).IOUtils.getChildren = async () => children;
    syncs.length = 0;
    layoutChecks.length = 0;
    createdVenv = false;
    (globalThis as any).Zotero.locale = "en-US";
  });

  it("uses the bundled catalog while offline and shows installation for a missing environment", async function () {
    const state = await inspect(true);
    assert.equal(state.action, "install");
    assert.equal(state.targetRevision, BUNDLED_ENV_MANIFEST.revision);
    assert.include(state.warning || "", "offline");
  });

  it("uses Zotero's window globals when AbortController is absent from the plugin scope", async function () {
    const saved = globalThis.AbortController;
    try {
      (globalThis as any).AbortController = undefined;
      const state = await inspect(true);
      assert.equal(state.action, "install");
      assert.include(state.warning || "", "offline");
    } finally {
      (globalThis as any).AbortController = saved;
    }
  });

  it("keeps the active environment when staged installation fails", async function () {
    const key = "extensions.zotero.aidea.translate.envActiveV2";
    const current = JSON.stringify({
      dir: oldDir,
      revision: 0,
      sha256: BUNDLED_ENV_MANIFEST.requirementsSha256,
    });
    prefs.set(key, current);
    files.set(`${oldDir}/${pyRelativePath}`, "");
    files.set(`${oldDir}/${cliRelativePath}`, "");
    files.set(`${oldDir}/requirements.lock`, BUNDLED_ENV_REQUIREMENTS);
    let failed = false;
    try {
      await installOrUpdate(() => undefined);
    } catch {
      failed = true;
    }
    assert.isTrue(failed);
    assert.equal(prefs.get(key), current);
    assert.isTrue(
      removed.some((path) =>
        path.includes(
          `aidea-translate-env-v2-r${BUNDLED_ENV_MANIFEST.revision}-`,
        ),
      ),
    );
  });

  it("removes leftover environments after activation but keeps the rollback one", async function () {
    const key = "extensions.zotero.aidea.translate.envActiveV2";
    const profile = "/tmp/aidea-test-profile";
    const previousDir = `${profile}/aidea-translate-env-v2-r0-0123abcd-prev0000`;
    prefs.set(
      key,
      JSON.stringify({
        dir: previousDir,
        revision: 0,
        sha256: BUNDLED_ENV_MANIFEST.requirementsSha256,
      }),
    );
    files.set(`${previousDir}/requirements.lock`, BUNDLED_ENV_REQUIREMENTS);
    installSucceeds = true;
    const stale = `${profile}/aidea-translate-env-v2-r0-0123abcd-stale000`;
    (globalThis as any).IOUtils.getChildren = async () => {
      const activeDir = JSON.parse(prefs.get(key) || "{}").dir;
      return [
        activeDir,
        previousDir,
        stale,
        `${profile}/aidea-translate-env`,
        `${profile}/aidea-translate-env-catalog.json`,
        `${profile}/zotero.sqlite`,
      ];
    };
    const result = await installOrUpdate(() => undefined);
    const active = JSON.parse(prefs.get(key) || "{}");
    assert.equal(result.environment.venvDir, active.dir);
    assert.equal(active.previous.dir, previousDir);
    assert.sameMembers(
      removed.filter((path) => path.startsWith(profile + "/")),
      [stale],
    );
  });

  it("runs the packaged layout probe during installation and forced runtime checks", async function () {
    installSucceeds = true;
    const { environment } = await installOrUpdate(() => undefined);
    if (environment.status !== "ready")
      assert.fail("Installation did not return a ready environment");
    const inspection = await inspect(true);
    assert.equal(inspection.action, "current");
    assert.equal(inspection.installedRevision, BUNDLED_ENV_MANIFEST.revision);
    assert.equal(inspection.environment.venvDir, environment.venvDir);
    assert.lengthOf(probeDirs, 2);
    assert.deepEqual(
      layoutChecks,
      probeDirs.map((dir) => ({
        python: environment.pythonBin,
        path: dir + "/aidea_verify_layout.py",
      })),
    );
    for (const dir of probeDirs) assert.include(removed, dir);
  });

  it("shares forced and automatic runtime checks and never serves a stale success during repair", async function () {
    const { verifyTranslationEnvironmentRuntime: verify } =
      await import("../../src/modules/pdfTranslator/translationEnvUpdater");
    installSucceeds = true;
    const { environment } = await installOrUpdate(() => undefined);
    const before = layoutChecks.length;
    probeFails = true;
    const results = await Promise.all(
      Array.from({ length: 24 }, (_, i) => verify(environment, i % 2 === 0)),
    );
    assert.isTrue(results.every((r) => !r.ok));
    assert.lengthOf(layoutChecks, before + 1);
    probeFails = false;
    assert.isTrue((await verify(environment)).ok);
    assert.lengthOf(layoutChecks, before + 2);
    assert.isTrue((await verify(environment)).ok);
    assert.lengthOf(layoutChecks, before + 2);
  });

  it("cleans up a failed layout check before activating the staged environment", async function () {
    installSucceeds = true;
    probeFails = true;
    let message = "";
    try {
      await installOrUpdate(() => undefined);
    } catch (err) {
      message = String(err);
    }
    assert.include(message, "exit code 1");
    assert.lengthOf(probeDirs, 1);
    assert.include(removed, probeDirs[0]);
    assert.isUndefined(
      prefs.get("extensions.zotero.aidea.translate.envActiveV2"),
    );
    assert.isTrue(
      removed.some((path) =>
        path.startsWith("/tmp/aidea-test-profile/aidea-translate-env-v2-r"),
      ),
    );
  });

  it("installs with hash checking and falls back to the other download source", async function () {
    installSucceeds = true;
    failingSource = "official";
    const steps: string[] = [];
    const result = await installOrUpdate((step) => steps.push(step));
    assert.equal(result.environment.status, "ready");
    assert.include(steps, "retry");
    assert.lengthOf(syncs, 2);
    assert.isEmpty(syncs[0].mirror);
    assert.match(syncs[1].mirror, /^https:\/\//);
    assert.isTrue(syncs.every(({ hashes }) => hashes));
  });

  it("starts with the mirror for a Simplified Chinese Zotero", async function () {
    (globalThis as any).Zotero.locale = "zh-CN";
    installSucceeds = true;
    await installOrUpdate(() => undefined);
    assert.lengthOf(syncs, 1);
    assert.isTrue(syncs[0].pythonMirror);
  });

  it("does not fall back when the download source is set explicitly", async function () {
    prefs.set(
      "extensions.zotero.aidea.translate.envDownloadSource",
      "official",
    );
    installSucceeds = true;
    failingSource = "official";
    let failed = false;
    try {
      await installOrUpdate(() => undefined);
    } catch {
      failed = true;
    }
    assert.isTrue(failed);
    assert.lengthOf(syncs, 1);
  });

  it("refuses an unsupported system before downloading anything", async function () {
    probeOutput = isWindows ? "x86" : "x86_64\n21.6.0\n";
    installSucceeds = true;
    let message = "";
    try {
      await installOrUpdate(() => undefined);
    } catch (err) {
      message = String(err);
    }
    assert.include(message, isWindows ? "64-bit" : "macOS 13");
    assert.isFalse(createdVenv);
  });

  it("does not reinstall an already healthy current environment", async function () {
    const key = "extensions.zotero.aidea.translate.envActiveV2";
    const current = JSON.stringify({
      dir: oldDir,
      revision: BUNDLED_ENV_MANIFEST.revision,
      sha256: BUNDLED_ENV_MANIFEST.requirementsSha256,
    });
    prefs.set(key, current);
    files.set(`${oldDir}/${pyRelativePath}`, "");
    files.set(`${oldDir}/${cliRelativePath}`, "");
    files.set(`${oldDir}/requirements.lock`, BUNDLED_ENV_REQUIREMENTS);
    const result = await installOrUpdate(() => undefined);
    assert.equal(result.action, "current");
    assert.equal(prefs.get(key), current);
    assert.isFalse(
      removed.some((path) =>
        path.includes(
          `aidea-translate-env-v2-r${BUNDLED_ENV_MANIFEST.revision}-`,
        ),
      ),
    );
  });

  it("uses the last validated online catalog when offline", async function () {
    const revision = BUNDLED_ENV_MANIFEST.revision + 1;
    const remote = {
      ...BUNDLED_ENV_MANIFEST,
      revision,
      requirementsUrl: `https://visterainer.github.io/aidea-zotero/translate-env/requirements-${revision}.lock`,
    };
    (globalThis as any).fetch = async (url: string) => ({
      ok: true,
      text: async () =>
        url.endsWith("manifest-v2.json")
          ? JSON.stringify(remote)
          : BUNDLED_ENV_REQUIREMENTS,
    });
    const online = await inspect(true);
    assert.equal(online.targetRevision, revision);
    (globalThis as any).fetch = async () => {
      throw new Error("offline");
    };
    const offline = await inspect(false);
    assert.equal(offline.targetRevision, revision);
  });

  it("does not downgrade a healthy environment when only an older offline catalog is available", async function () {
    const revision = BUNDLED_ENV_MANIFEST.revision + 1;
    const key = "extensions.zotero.aidea.translate.envActiveV2";
    prefs.set(
      key,
      JSON.stringify({
        dir: oldDir,
        revision,
        sha256: BUNDLED_ENV_MANIFEST.requirementsSha256,
      }),
    );
    files.set(`${oldDir}/${pyRelativePath}`, "");
    files.set(`${oldDir}/${cliRelativePath}`, "");
    files.set(`${oldDir}/requirements.lock`, BUNDLED_ENV_REQUIREMENTS);
    const result = await installOrUpdate(() => undefined);
    assert.equal(result.action, "current");
    assert.equal(JSON.parse(prefs.get(key) || "{}").revision, revision);
  });
});
