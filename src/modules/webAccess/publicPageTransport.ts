import { isBlockedPrivateHost, isSafePublicHttpUrl } from "./urlSafety";

// Chromium/Gecko fetch cannot bind a connection to an approved DNS answer.
// Keep the original hostname for HTTP Host, SNI and certificate verification.
async function publicAddresses(
  host: string,
  signal: AbortSignal,
): Promise<string[]> {
  if (signal.aborted) throw new Error("Aborted");
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) {
    return [host.replace(/^\[|\]$/g, "")];
  }
  return new Promise((resolve, reject) => {
    const cancel = () => {
      request.cancel(Components.results.NS_ERROR_ABORT);
      reject(new Error("Aborted"));
    };
    const request = Services.dns.asyncResolve(
      host,
      0,
      0,
      null!,
      {
        onLookupComplete(_request, record, status) {
          signal.removeEventListener("abort", cancel);
          try {
            if (!Components.isSuccessCode(status))
              throw new Error("DNS lookup failed");
            const answer = record.QueryInterface!(
              Components.interfaces.nsIDNSAddrRecord,
            );
            const addresses: string[] = [];
            while (answer.hasMore())
              addresses.push(answer.getNextAddrAsString());
            if (!addresses.length || addresses.some(isBlockedPrivateHost)) {
              throw new Error("Blocked non-public DNS destination");
            }
            resolve(addresses);
          } catch (err) {
            reject(err);
          }
        },
      },
      Services.tm.currentThread,
    );
    signal.addEventListener("abort", cancel, { once: true });
  });
}

async function proxyForPage(
  url: URL,
  signal: AbortSignal,
): Promise<nsIProxyInfo | null> {
  if (signal.aborted) throw new Error("Aborted");
  const service: nsIProtocolProxyService = Reflect.get(
    Components.classes,
    "@mozilla.org/network/protocol-proxy-service;1",
  ).getService(Components.interfaces.nsIProtocolProxyService);
  return new Promise((resolve, reject) => {
    const cancel = () => {
      request.cancel(Components.results.NS_ERROR_ABORT);
      reject(new Error("Aborted"));
    };
    const request = service.asyncResolve(Services.io.newURI(url.href), 0, {
      onProxyAvailable(_request, _channel, proxy, status) {
        signal.removeEventListener("abort", cancel);
        if (!Components.isSuccessCode(status))
          reject(new Error("Proxy lookup failed"));
        else resolve(proxy);
      },
    });
    signal.addEventListener("abort", cancel, { once: true });
  });
}

type PipeProcess = {
  stdin: { write(value: string): Promise<unknown>; close(): Promise<unknown> };
  stdout: { read(): Promise<ArrayBuffer> };
  kill(timeout?: number): Promise<unknown>;
  wait(): Promise<{ exitCode: number }>;
};

function subprocessModule(): {
  call(options: { command: string; arguments: string[] }): Promise<PipeProcess>;
} {
  return ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs")
    .Subprocess;
}

/** One GET, no automatic redirects, no cookies, ambient proxies or curlrc. */
export async function fetchPublicPageHop(
  url: URL,
  signal: AbortSignal,
  maxBytes: number,
  accept: string,
): Promise<Response> {
  if (!isSafePublicHttpUrl(url.href))
    throw new Error("Blocked unsafe or private URL");
  const proxy = await proxyForPage(url, signal);
  const addresses = await publicAddresses(url.hostname, signal);
  const host = url.hostname;
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const args = [
    "-q",
    "--globoff",
    "--silent",
    "--noproxy",
    "*",
    "--proto",
    "=http,https",
    "--max-time",
    "15",
    "--include",
    "--compressed",
    "--suppress-connect-headers",
    "--header",
    "Accept: " + accept,
  ];
  const pinned = addresses.map((ip) =>
    ip.includes(":") ? "[" + ip + "]" : ip,
  );
  if (proxy && proxy.type !== "direct") {
    // Tunnel to the validated address, including for plain HTTP. The proxy must
    // not perform a second lookup of the original hostname.
    const scheme = {
      http: "http",
      https: "https",
      socks: "socks5",
      socks4: "socks4",
    }[proxy.type];
    if (!scheme) throw new Error("Unsupported page proxy");
    const proxyHost = proxy.host.includes(":")
      ? "[" + proxy.host + "]"
      : proxy.host;
    args.push(
      "--noproxy",
      "",
      "--proxy",
      scheme + "://" + proxyHost + ":" + proxy.port,
      "--proxytunnel",
      "--connect-to",
      host + ":" + port + ":" + pinned[0] + ":" + port,
    );
  } else if (!host.startsWith("[") && !/^[\d.]+$/.test(host)) {
    args.push("--resolve", host + ":" + port + ":" + pinned.join(","));
  }
  // Supply the URL on stdin so signed URLs aren't exposed in process listings.
  args.push("--config", "-");
  const command = Zotero.isWin
    ? PathUtils.join(
        Services.dirsvc.get("WinD", Components.interfaces.nsIFile).path,
        "System32",
        "curl.exe",
      )
    : "/usr/bin/curl";
  if (signal.aborted) throw new Error("Aborted");
  const child = await subprocessModule().call({ command, arguments: args });
  const stop = () => {
    void child.kill(0).catch(() => undefined);
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (signal.aborted) throw new Error("Aborted");
    await child.stdin.write(
      'url = "' + url.href.replace(/["\\]/g, "\\$&") + '"\n',
    );
    await child.stdin.close();
    const decoder = new TextDecoder("latin1");
    let header = "";
    let headers: Headers | undefined;
    let status = 0;
    const body = new Uint8Array(maxBytes);
    let length = 0;
    while (true) {
      let chunk = new Uint8Array(await child.stdout.read());
      if (!chunk.length) break;
      if (!headers) {
        // Header terminators can span pipe reads. Decode only until the empty line.
        const previous = header.length;
        header += decoder.decode(chunk);
        const end = header.indexOf("\r\n\r\n");
        if ((end < 0 ? header.length : end) > 65536)
          throw new Error("Page headers too large");
        if (end < 0) continue;
        const lines = header.slice(0, end).split("\r\n");
        status = Number(lines.shift()?.match(/^HTTP\/[\d.]+ (\d{3})\b/)?.[1]);
        if (status < 200 || status > 599 || !Number.isInteger(status))
          throw new Error("Invalid HTTP status");
        headers = new Headers();
        for (const line of lines) {
          const colon = line.indexOf(":");
          if (colon > 0)
            headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
        }
        chunk = chunk.subarray(end + 4 - previous);
        if (status >= 300 && status < 400) break;
      }
      const take = Math.min(chunk.length, maxBytes - length);
      body.set(chunk.subarray(0, take), length);
      length += take;
      if (length === maxBytes) break;
    }
    if (!headers || signal.aborted)
      throw new Error("Page request did not complete");
    if (
      length < maxBytes &&
      !(status >= 300 && status < 400) &&
      (await child.wait()).exitCode !== 0
    ) {
      throw new Error("Page download failed");
    }
    const ResponseCtor = Zotero.getMainWindow().Response;
    return new ResponseCtor(length ? body.subarray(0, length) : null, {
      status,
      headers,
    });
  } finally {
    signal.removeEventListener("abort", stop);
    await child.kill(0).catch(() => undefined);
  }
}
