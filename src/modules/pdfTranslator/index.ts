/* ---------------------------------------------------------------------------
 * pdfTranslator/index.ts  –  Translation flow orchestrator
 *
 * Coordinates:  envManager → configWriter → processRunner → progressPoller
 * -------------------------------------------------------------------------*/

import type { TranslateParams, TranslateState, ProgressData } from "./types";
import type { TranslateCredentials } from "./modelResolver";
import { checkEnvironment } from "./envManager";
import {
  installOrUpdateTranslationEnvironment,
  verifyTranslationEnvironmentRuntime,
} from "./translationEnvUpdater";
import { childProxyEnvironment } from "../../utils/childProxy";
import { generateConfigToml, generateTaskJson } from "./configWriter";
import { launchProcess, type RunningProcess } from "./processRunner";
import { createRunDirectory } from "./queueWorkspace";
import { ProgressPoller } from "./progressPoller";

declare const Services: any;
declare const rootURI: string | undefined;

/** Callback signature for UI updates */
export type TranslateUICallback = (event: TranslateEvent) => void;

export type TranslateEvent =
  | { type: "state"; state: TranslateState }
  | { type: "progress"; data: ProgressData }
  | { type: "env_progress"; step: string; detail: string }
  | { type: "error"; message: string };

/**
 * TranslateController  –  manages the lifecycle of a single translation job.
 *
 * Usage:
 *   const ctrl = new TranslateController(uiCallback);
 *   await ctrl.start(params);   // kicks off translation
 *   ctrl.pause();               // kills subprocess
 *   ctrl.abort();               // stops subprocess and returns to idle
 *   await ctrl.start(params);   // resumes via matching private checkpoints
 */
export class TranslateController {
  private state: TranslateState = "idle";
  private process: RunningProcess | null = null;
  private poller: ProgressPoller | null = null;
  private activeLockPath = "";
  private runGeneration = 0;

  constructor(private callback: TranslateUICallback) {}

  getState(): TranslateState {
    return this.state;
  }

  /* ── Install environment ── */

  async setupEnv(): Promise<void> {
    this.setState("running");
    try {
      await installOrUpdateTranslationEnvironment((step, detail) => {
        this.callback({ type: "env_progress", step, detail });
      });
      this.setState("idle");
    } catch (err) {
      this.setState("error");
      this.callback({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /* ── Start / resume translation ── */

  async start(
    params: TranslateParams,
    credentials: TranslateCredentials,
  ): Promise<void> {
    const generation = ++this.runGeneration;
    /* 1. Check environment */
    const env = await checkEnvironment();
    if (env.status !== "ready") {
      const diag = env.diagnostics?.length
        ? `\n${env.diagnostics.join("\n")}`
        : "";
      this.callback({
        type: "error",
        message: `Environment not ready: ${env.status}${diag}`,
      });
      return;
    }
    const runtime = await verifyTranslationEnvironmentRuntime(env);
    if (!runtime.ok) {
      this.callback({
        type: "error",
        message: `Translation environment needs repair: ${runtime.detail || "unknown error"}`,
      });
      return;
    }

    /* 2. Temp file paths */
    const tmpDir = await createRunDirectory();
    const jobId = PathUtils.filename(tmpDir);

    const configPath = PathUtils.join(tmpDir, "config.toml");
    const taskPath = PathUtils.join(tmpDir, "task.json");
    const progressPath = PathUtils.join(tmpDir, "progress.json");
    const logPath = PathUtils.join(tmpDir, "bridge.log");
    const lockPath = PathUtils.join(tmpDir, "running.lock");

    /* 3. Write config.toml with OAuth token */
    const toml = generateConfigToml({
      model: params.modelId,
      apiKey: credentials.apiKey,
      apiUrl: credentials.apiUrl,
      sourceLang: params.sourceLang,
      targetLang: params.targetLang,
      qps: params.qps ?? 10,
      noDual: !params.generateDual,
      noMono: !params.generateMono,
      disableRichTextTranslate: params.disableRichTextTranslate,
      enhanceCompatibility: params.enhanceCompatibility,
      translateTableText: params.translateTableText,
      fontFamily: params.fontFamily,
      ocr: params.ocr,
      autoOcr: params.autoOcr,
      saveGlossary: params.saveGlossary,
      disableGlossary: params.disableGlossary,
      dualMode: params.dualMode,
      transFirst: params.transFirst,
      skipClean: params.skipClean,
      noWatermark: params.noWatermark,
      enableJsonModeIfRequested:
        credentials.oauthProxy?.provider === "openai-codex",
      poolMaxWorker: params.poolMaxWorker ?? 1,
    });
    await IOUtils.writeUTF8(configPath, toml);

    /* 4. Write task.json */
    const childProxy = await childProxyEnvironment();
    const taskJson = generateTaskJson({
      childProxy,
      pdf2zhBin: env.pdf2zhBin,
      pdfPath: params.pdfPath,
      outputDir: params.outputDir,
      configFile: configPath,
      progressFile: progressPath,
      logFile: logPath,
      modelId: params.modelId,
      sourceLang: params.sourceLang,
      targetLang: params.targetLang,
      noDual: !params.generateDual,
      noMono: !params.generateMono,
      qps: params.qps ?? 10,
      poolMaxWorker: params.poolMaxWorker ?? 1,
      disableRichTextTranslate: params.disableRichTextTranslate,
      enhanceCompatibility: params.enhanceCompatibility,
      translateTableText: params.translateTableText,
      fontFamily: params.fontFamily,
      ocr: params.ocr,
      autoOcr: params.autoOcr,
      saveGlossary: params.saveGlossary,
      disableGlossary: params.disableGlossary,
      dualMode: params.dualMode,
      transFirst: params.transFirst,
      skipClean: params.skipClean,
      noWatermark: params.noWatermark,
      skipReferencesAuto: params.skipReferencesAuto,
      keepAppendixTranslated: params.keepAppendixTranslated,
      protectAuthorBlock: params.protectAuthorBlock,
      oauthProxy: credentials.oauthProxy,
      providerId: credentials.providerId,
      segmentCacheDir: params.segmentCacheDir,
    });

    /* 5. Clean stale progress file */
    try {
      await IOUtils.remove(progressPath);
    } catch {
      /* ok */
    }
    await IOUtils.writeUTF8(
      lockPath,
      JSON.stringify(
        {
          jobId,
          pdfPath: params.pdfPath,
          outputDir: params.outputDir,
          startedAt: Date.now(),
        },
        null,
        2,
      ),
    );
    if (generation !== this.runGeneration) {
      await IOUtils.remove(lockPath, { ignoreAbsent: true });
      return;
    }
    this.activeLockPath = lockPath;

    try {
      /* 6. Find bridge script */
      const bridgePath = this.getBridgeScriptPath(tmpDir, params.targetLang);
      this.callback({
        type: "env_progress",
        step: "bridge",
        detail: `Bridge script: ${bridgePath}`,
      });
      this.callback({
        type: "env_progress",
        step: "workspace",
        detail: `Task workspace: ${tmpDir}`,
      });

      /* 7. Launch bridge subprocess */
      // Write credentials last. A failure resolving the bridge or preparing
      // its workspace must not leave an unused credential file behind.
      await IOUtils.writeUTF8(taskPath, taskJson);
      if (generation !== this.runGeneration) {
        await IOUtils.remove(taskPath, { ignoreAbsent: true });
        return;
      }
      this.setState("running");
      this.process = launchProcess(env.pythonBin, [bridgePath, taskPath]);
    } catch (err) {
      this.clearActiveLock();
      await IOUtils.remove(taskPath, { ignoreAbsent: true }).catch(
        () => undefined,
      );
      // Nothing is running; "running" would block every later translation.
      this.setState("error");
      throw err;
    }

    /* 8. Start progress poller */
    // A report can arrive before the bridge has flushed and exited. Do not
    // release ownership or hand output to Zotero until both signals agree.
    const terminal: { report?: ProgressData } = {};
    const poller = new ProgressPoller(progressPath, (data) => {
      if (generation !== this.runGeneration || this.state !== "running") return;
      if (data.status === "done") {
        if (
          data.outputFiles?.length &&
          data.outputFiles.every((file) => {
            const receipt = data.outputReceipts?.[file];
            return (
              receipt &&
              receipt.size > 0 &&
              /^[0-9a-f]{64}$/i.test(receipt.sha256)
            );
          })
        ) {
          terminal.report = data;
          return;
        }
        data = {
          ...data,
          status: "error",
          progress: 0,
          message:
            "Translation engine did not supply verified output receipts.",
        };
      }
      this.callback({ type: "progress", data });
      if (data.status === "error") {
        this.setState("error");
        const detail = (data.errorDetail || "").trim();
        const logHint = data.logFile ? ` (log: ${data.logFile})` : "";
        const message = detail
          ? `${data.message}\n${detail}${logHint}`
          : `${data.message}${logHint}`;
        this.callback({ type: "error", message });
      }
    });
    this.poller = poller;
    poller.start();

    /* 9. Handle process completion */
    const proc = this.process;
    try {
      const exitCode = await proc.done;
      if (generation !== this.runGeneration) return;
      // Give poller one final tick to read the "done" status from progress.json.
      // After pause/abort the killed bridge may have written an "error"
      // status; reading it would flip a paused job to "error".
      if (this.poller === poller && this.state === "running") {
        try {
          await poller.flush();
        } catch {
          /* ok */
        }
      }
      if (generation !== this.runGeneration) return;
      if (exitCode === 0 && this.state === "running" && terminal.report) {
        this.callback({ type: "progress", data: terminal.report });
        this.setState("done");
      } else if (exitCode === 0 && this.state === "running") {
        this.setState("error");
        this.callback({
          type: "error",
          message: "Translation ended without a verified output report.",
        });
      } else if (exitCode !== 0 && this.state === "running") {
        this.setState("error");
        this.callback({
          type: "error",
          message: `Bridge process exited with code ${exitCode}`,
        });
      }
    } catch (err) {
      if (generation === this.runGeneration && this.state === "running") {
        this.setState("error");
        this.callback({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      poller.stop();
      if (generation === this.runGeneration) {
        this.poller = null;
        this.process = null;
        this.clearActiveLock();
      }
      // task.json holds credentials. The bridge deletes it after reading;
      // this covers a bridge that never started.
      void IOUtils.remove(taskPath, { ignoreAbsent: true }).catch(
        () => undefined,
      );
      void IOUtils.remove(PathUtils.join(tmpDir, "ocr-input"), {
        recursive: true,
        ignoreAbsent: true,
      }).catch(() => undefined);
    }
  }

  /* ── Pause (kill subprocess) ── */

  pause(): void {
    if (this.state !== "running") return;
    ++this.runGeneration;
    this.process?.kill();
    this.poller?.stop();
    this.process = null;
    this.clearActiveLock();
    this.setState("paused");
  }

  abort(): void {
    ++this.runGeneration;
    this.process?.kill();
    this.poller?.stop();
    this.process = null;
    this.clearActiveLock();
    this.setState("idle");
  }

  /* ── Internals ── */

  private setState(s: TranslateState): void {
    this.state = s;
    this.callback({ type: "state", state: s });
  }

  private clearActiveLock(): void {
    const lockPath = this.activeLockPath;
    this.activeLockPath = "";
    if (!lockPath) return;
    try {
      void IOUtils.remove(lockPath).catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  /** Resolve path to addon/scripts/aidea_bridge.py */
  private getBridgeScriptPath(stageDir: string, targetLang: string): string {
    const rootUris = this.getAddonRootUriCandidates();
    const candidates = this.getAddonDirCandidates(rootUris);
    for (const addonDir of candidates) {
      const bridgePath = this.tryJoin(addonDir, "scripts", "aidea_bridge.py");
      if (!bridgePath) continue;
      if (this.fileExists(bridgePath)) return bridgePath;
    }

    for (const root of rootUris) {
      const extracted = this.extractBridgeFromJarRootUri(
        root,
        stageDir,
        targetLang,
      );
      if (extracted && this.fileExists(extracted)) return extracted;
    }

    throw new Error(
      "Cannot resolve bridge script path (aidea_bridge.py). " +
        "Addon root URI/path is unavailable in current runtime context.",
    );
  }

  private getAddonRootUriCandidates(): string[] {
    const uris = [
      this.asNonEmptyString((globalThis as any)?.rootURI),
      this.asNonEmptyString((globalThis as any)?._globalThis?.rootURI),
      this.asNonEmptyString(typeof rootURI !== "undefined" ? rootURI : ""),
    ].filter(Boolean);

    const out: string[] = [];
    const seen = new Set<string>();
    for (const uri of uris) {
      const key = uri.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
    return out;
  }

  private getAddonDirCandidates(rootUris: string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const uri of rootUris) {
      const path = this.uriOrPathToNativePath(uri);
      if (!path) continue;
      if (seen.has(path)) continue;
      seen.add(path);
      out.push(path);
    }
    return out;
  }

  private tryJoin(base: string, ...segments: string[]): string {
    try {
      return PathUtils.join(base, ...segments);
    } catch {
      return "";
    }
  }

  private extractBridgeFromJarRootUri(
    rootUri: string,
    stageDir: string,
    targetLang: string,
  ): string {
    const raw = this.asNonEmptyString(rootUri);
    if (!raw || !raw.startsWith("jar:")) return "";

    try {
      const Ci = Components.interfaces as any;
      const Cc = Components.classes as any;
      const uri = Services.io.newURI(raw);
      const jarUri = uri.QueryInterface(Ci.nsIJARURI);
      const jarFileUri = jarUri.JARFile.QueryInterface(Ci.nsIFileURL);
      const jarFile = jarFileUri.file;
      if (!jarFile?.exists?.()) return "";

      const jarRoot = String(jarUri.JAREntry || "")
        .replace(/^\/+/, "")
        .replace(/\/+$/, "");
      const scripts = [
        "aidea_bridge.py",
        "aidea_completion.py",
        "aidea_scan_ocr.py",
        "aidea_pdf_text.py",
        "aidea_pdf_pipeline.py",
        "aidea_pdf_tables.py",
      ];
      if (/^fa(?:[-_]|$)/i.test(targetLang)) {
        scripts.push(
          "aidea_persian_backend.py",
          "aidea_persian_render.py",
          "aidea_persian_text.py",
          "aidea_persian_pdf.py",
        );
      }
      const zipReader = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(
        Ci.nsIZipReader,
      );
      zipReader.open(jarFile);
      try {
        for (const name of scripts) {
          const entry = [jarRoot, "scripts", name].filter(Boolean).join("/");
          if (!zipReader.hasEntry(entry)) return "";
          const outPath = this.tryJoin(stageDir, name);
          if (!outPath) return "";
          const file = Cc["@mozilla.org/file/local;1"].createInstance(
            Ci.nsIFile,
          );
          file.initWithPath(outPath);
          if (file.exists()) file.remove(false);
          zipReader.extract(entry, file);
        }
        return this.tryJoin(stageDir, scripts[0]);
      } finally {
        try {
          zipReader.close();
        } catch {
          /* ignore */
        }
      }
    } catch {
      return "";
    }
  }

  private asNonEmptyString(value: unknown): string {
    const text = typeof value === "string" ? value.trim() : "";
    return text;
  }

  private uriOrPathToNativePath(value: string): string {
    const raw = this.asNonEmptyString(value);
    if (!raw) return "";
    const isWin = Boolean((Zotero as any).isWin);

    // Native Windows path, e.g. C:\...
    if (isWin && /^[A-Za-z]:[\\/]/.test(raw)) {
      return raw.replace(/\//g, "\\");
    }

    // UNC path on Windows.
    if (isWin && raw.startsWith("\\\\")) {
      return raw;
    }

    // Non-file URI schemes are not local paths (e.g. jar:, chrome:).
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !raw.startsWith("file://")) {
      return "";
    }

    // file:///C:/... or file:///home/...
    if (raw.startsWith("file://")) {
      let noScheme = raw.replace(/^file:\/\//i, "");
      if (isWin) {
        noScheme = noScheme.replace(/^localhost\//i, "");
        noScheme = noScheme.replace(/^\/+/, "");
      } else {
        if (noScheme.startsWith("localhost/")) {
          noScheme = noScheme.slice("localhost".length);
        }
        if (!noScheme.startsWith("/")) {
          noScheme = `/${noScheme}`;
        }
      }

      const decoded = decodeURIComponent(noScheme);
      if (isWin) {
        if (!/^[A-Za-z]:[\\/]/.test(decoded)) return "";
        return decoded.replace(/\//g, "\\");
      }
      return decoded.replace(/\/+/g, "/");
    }

    // Already a native absolute path.
    if (isWin) return raw.replace(/\//g, "\\");
    return raw;
  }

  private fileExists(path: string): boolean {
    try {
      const file = (Components.classes as any)[
        "@mozilla.org/file/local;1"
      ].createInstance((Components.interfaces as any).nsIFile);
      file.initWithPath(path);
      return Boolean(file.exists());
    } catch {
      return false;
    }
  }
}
