import { currentPlatform, runShellCommand } from "./processRunner";
export type SystemProxyConfig = {
  httpHost?: string;
  httpPort?: number;
  httpsHost?: string;
  httpsPort?: number;
  socksHost?: string;
  socksPort?: number;
  socksVersion?: 4 | 5;
  noProxy?: string;
  envUrl?: string;
};

type ZoteroProxySnapshot = SystemProxyConfig & {
  type: number;
};

function hasUsableSystemProxy(proxy: SystemProxyConfig): boolean {
  return Boolean(
    (proxy.httpHost && proxy.httpPort) ||
    (proxy.httpsHost && proxy.httpsPort) ||
    (proxy.socksHost && proxy.socksPort),
  );
}

function parseHostPort(value: string): { host: string; port: number } | null {
  const [host, portText] = String(value || "")
    .trim()
    .split(":");
  const port = Number(portText);
  if (!host || !Number.isInteger(port) || port <= 0) return null;
  return { host: host.trim(), port };
}

function normalizeNoProxy(value: string | undefined): string {
  return String(value || "")
    .split(/[;,]/g)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .join(",");
}

function normalizeProxyHost(value: string | undefined): string {
  return String(value || "")
    .trim()
    .replace(/^\[(::1)\]$/i, "$1")
    .toLowerCase();
}

function endpointSignature(host?: string, port?: number): string {
  const normalizedHost = normalizeProxyHost(host);
  const normalizedPort =
    typeof port === "number" && Number.isFinite(port) && port > 0
      ? String(port)
      : "";
  return normalizedHost && normalizedPort
    ? `${normalizedHost}:${normalizedPort}`
    : "";
}

export function getSystemProxySignature(proxy: SystemProxyConfig): string {
  return [
    `http=${endpointSignature(proxy.httpHost, proxy.httpPort)}`,
    `https=${endpointSignature(proxy.httpsHost, proxy.httpsPort)}`,
    `socks=${endpointSignature(proxy.socksHost, proxy.socksPort)}`,
    `socksVersion=${proxy.socksHost && proxy.socksPort ? proxy.socksVersion || 5 : ""}`,
    `noProxy=${normalizeNoProxy(proxy.noProxy)}`,
  ].join(";");
}

export function parseProxyUrl(value: string): SystemProxyConfig | null {
  const raw = String(value || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw.includes("://") ? raw : `http://${raw}`);
    const protocol = url.protocol.replace(/:$/, "").toLowerCase();
    const host = url.hostname.trim();
    const defaultPort = protocol.startsWith("socks")
      ? 1080
      : protocol === "https"
        ? 443
        : 80;
    const port = Number(url.port || defaultPort);
    if (!host || !Number.isInteger(port) || port <= 0) return null;
    const envUrl = raw;
    if (protocol.startsWith("socks")) {
      return {
        socksHost: host,
        socksPort: port,
        socksVersion: protocol === "socks4" ? 4 : 5,
        envUrl,
      };
    }
    return {
      httpHost: host,
      httpPort: port,
      httpsHost: host,
      httpsPort: port,
      envUrl,
    };
  } catch {
    const parsed = parseHostPort(raw);
    if (!parsed) return null;
    return {
      httpHost: parsed.host,
      httpPort: parsed.port,
      httpsHost: parsed.host,
      httpsPort: parsed.port,
      envUrl: `http://${parsed.host}:${parsed.port}`,
    };
  }
}

function getZoteroProxySnapshot(prefSvc: any): ZoteroProxySnapshot {
  const getInt = (key: string, fallback = 0): number => {
    try {
      return prefSvc.getIntPref(key, fallback);
    } catch {
      return fallback;
    }
  };
  const getChar = (key: string): string => {
    try {
      return String(prefSvc.getCharPref(key) || "").trim();
    } catch {
      return "";
    }
  };
  return {
    type: getInt("network.proxy.type", 0),
    httpHost: getChar("network.proxy.http") || undefined,
    httpPort: getInt("network.proxy.http_port", 0) || undefined,
    httpsHost: getChar("network.proxy.ssl") || undefined,
    httpsPort: getInt("network.proxy.ssl_port", 0) || undefined,
    socksHost: getChar("network.proxy.socks") || undefined,
    socksPort: getInt("network.proxy.socks_port", 0) || undefined,
    socksVersion: (getInt("network.proxy.socks_version", 5) === 4 ? 4 : 5) as
      4 | 5,
    noProxy: getChar("network.proxy.no_proxies_on") || undefined,
  };
}

export function parseMacSystemProxy(raw: string): SystemProxyConfig | null {
  const getValue = (key: string): string => {
    const match = String(raw || "").match(
      new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, "m"),
    );
    return match ? match[1].trim() : "";
  };
  const isEnabled = (key: string) => getValue(key) === "1";
  const getPort = (key: string): number | undefined => {
    const value = Number(getValue(key));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  };

  const cfg: SystemProxyConfig = {};
  if (isEnabled("HTTPEnable")) {
    cfg.httpHost = getValue("HTTPProxy") || undefined;
    cfg.httpPort = getPort("HTTPPort");
  }
  if (isEnabled("HTTPSEnable")) {
    cfg.httpsHost = getValue("HTTPSProxy") || undefined;
    cfg.httpsPort = getPort("HTTPSPort");
  }
  if (isEnabled("SOCKSEnable")) {
    cfg.socksHost = getValue("SOCKSProxy") || undefined;
    cfg.socksPort = getPort("SOCKSPort");
    cfg.socksVersion = 5;
  }
  const exceptionsMatch = String(raw || "").match(
    /^\s*ExceptionsList\s*:\s*<array>\s*{([\s\S]*?)^\s*}/m,
  );
  if (exceptionsMatch) {
    const exceptions = exceptionsMatch[1]
      .split(/\r?\n/g)
      .map((line) => line.match(/^\s*\d+\s*:\s*(.+?)\s*$/)?.[1]?.trim() || "")
      .filter(Boolean);
    if (exceptions.length) {
      cfg.noProxy = exceptions.join(", ");
    }
  }

  return hasUsableSystemProxy(cfg) ? cfg : null;
}

async function readMacSystemProxyConfig(): Promise<SystemProxyConfig | null> {
  try {
    const result = await runShellCommand("/usr/sbin/scutil --proxy", {
      hidden: true,
      timeoutMs: 3000,
    });
    if (result.code !== 0) return null;
    return parseMacSystemProxy([result.stdout, result.stderr].join("\n"));
  } catch {
    return null;
  }
}

function readWindowsSystemProxyConfig(): SystemProxyConfig | null {
  const regKey = Cc["@mozilla.org/windows-registry-key;1"]?.createInstance(
    Ci.nsIWindowsRegKey,
  );
  if (!regKey) return null;

  try {
    regKey.open(
      regKey.ROOT_KEY_CURRENT_USER!,
      "Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
      regKey.ACCESS_READ!,
    );
    let proxyServer = "";
    let bypass = "";
    try {
      const enabled = regKey.readIntValue("ProxyEnable");
      if (!enabled) return null;
      proxyServer = regKey.readStringValue("ProxyServer").trim();
      try {
        bypass = regKey.readStringValue("ProxyOverride").trim();
      } catch {
        bypass = "";
      }
    } finally {
      regKey.close();
    }

    if (!proxyServer) return null;

    const cfg: SystemProxyConfig = {};
    if (proxyServer.includes("=")) {
      for (const part of proxyServer.split(";")) {
        const [proto, hostPort] = part.split("=");
        const parsed = parseHostPort(hostPort || "");
        if (!proto || !parsed) continue;
        const normalized = proto.trim().toLowerCase();
        if (normalized === "http") {
          cfg.httpHost = parsed.host;
          cfg.httpPort = parsed.port;
        } else if (normalized === "https") {
          cfg.httpsHost = parsed.host;
          cfg.httpsPort = parsed.port;
        } else if (normalized === "socks") {
          cfg.socksHost = parsed.host;
          cfg.socksPort = parsed.port;
          cfg.socksVersion = 5;
        }
      }
    } else {
      const parsed = parseHostPort(proxyServer);
      if (!parsed) return null;
      cfg.httpHost = parsed.host;
      cfg.httpPort = parsed.port;
      cfg.httpsHost = parsed.host;
      cfg.httpsPort = parsed.port;
    }

    if (bypass) {
      cfg.noProxy = bypass
        .split(";")
        .map((s: string) => s.trim())
        .filter(Boolean)
        .join(", ");
    }

    return hasUsableSystemProxy(cfg) ? cfg : null;
  } catch {
    return null;
  }
}

// Read only. Fetch continues to use Gecko's own connection policy. Only
// AIdea child processes get these values, and only for their lifetime.
export function childProxyValues(
  current: ZoteroProxySnapshot,
  system?: SystemProxyConfig | null,
): Record<string, string> {
  if (current.type === 0)
    return {
      HTTP_PROXY: "",
      HTTPS_PROXY: "",
      ALL_PROXY: "",
      NO_PROXY: "*",
      http_proxy: "",
      https_proxy: "",
      all_proxy: "",
      no_proxy: "*",
    };
  const cfg = current.type === 1 ? current : current.type === 5 ? system : null;
  if (!cfg) return {};
  const endpoint = (host?: string, port?: number, scheme = "http") => {
    if (
      !host ||
      !/^(?:[\w.-]+|\[[0-9a-f:]+\]|[0-9a-f]*:[0-9a-f:]+)$/i.test(host) ||
      !port ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    )
      return "";
    return `${scheme}://${host.includes(":") && !host.startsWith("[") ? "[" + host + "]" : host}:${port}`;
  };
  const all = endpoint(
    cfg.socksHost,
    cfg.socksPort,
    cfg.socksVersion === 4 ? "socks4" : "socks5",
  );
  const http = endpoint(cfg.httpHost, cfg.httpPort);
  const https = endpoint(cfg.httpsHost, cfg.httpsPort);
  if (!http && !https && !all) return {};
  const env: Record<string, string> = {};
  const noProxy = Array.from(
    new Set([
      ...normalizeNoProxy(cfg.noProxy)
        .split(",")
        .filter((v) => /^[*.\w:/[\]-]+$/.test(v)),
      "localhost",
      "127.0.0.1",
      "::1",
    ]),
  ).join(",");
  for (const [k, v] of Object.entries({
    HTTP_PROXY: http,
    HTTPS_PROXY: https,
    ALL_PROXY: all,
    NO_PROXY: noProxy,
  }))
    env[k] = env[k.toLowerCase()] = v;
  return env;
}

export async function childProxyEnvironment(): Promise<Record<string, string>> {
  try {
    const prefSvc = Cc["@mozilla.org/preferences-service;1"].getService(
      Ci.nsIPrefBranch,
    );
    if (!prefSvc?.getIntPref) return {};
    const current = getZoteroProxySnapshot(prefSvc);
    if (current.type !== 5) return childProxyValues(current);
    // On Linux the child already inherits the system's environment, including
    // credentials. Never put those credentials on the CLI or in the task JSON.
    const platform = currentPlatform();
    const system =
      platform === "macos"
        ? await readMacSystemProxyConfig()
        : platform === "windows"
          ? readWindowsSystemProxyConfig()
          : null;
    return childProxyValues(current, system);
  } catch {
    return {};
  }
}
