"use strict";

const http = require("node:http");
const https = require("node:https");
const dns = require("node:dns").promises;
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const ALLOWED_ROOT = "spawn.co";
const MAX_BODY_BYTES = 30 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 18000;
const MAX_REDIRECTS = 5;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const APP_CSP = [
  "default-src 'self'",
  "style-src 'self'",
  "script-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "form-action 'self'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'"
].join("; ");

const PROXY_CSP = [
  "default-src * data: blob:",
  "sandbox allow-scripts allow-forms allow-popups allow-downloads",
  "script-src * 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src * 'unsafe-inline'",
  "img-src * data: blob:",
  "font-src * data: blob:",
  "media-src * data: blob:",
  "connect-src * wss: blob:",
  "frame-src *",
  "worker-src * blob:",
  "form-action 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'"
].join("; ");

class ProxyError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function isAllowedHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  return host === ALLOWED_ROOT || host.endsWith("." + ALLOWED_ROOT);
}

function isPrivateIPv4(address) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const a = parts[0];
  const b = parts[1];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && parts[2] === 100))) ||
    (a === 203 && b === 0 && parts[2] === 113)
  );
}

function isPrivateIPv6(address) {
  const ip = address.toLowerCase().split("%")[0];
  if (ip === "::" || ip === "::1" || ip.startsWith("fc") || ip.startsWith("fd") ||
      /^fe[89ab]/.test(ip) || ip.startsWith("ff") || ip.startsWith("2001:db8:")) {
    return true;
  }
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) return isPrivateIPv4(mapped);
  }
  return false;
}

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !isPrivateIPv4(address);
  if (family === 6) return !isPrivateIPv6(address);
  return false;
}

async function resolvePublicAddress(hostname) {
  let records;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ProxyError(502, "The destination host could not be resolved.");
  }
  if (!records.length || records.some((record) => !isPublicAddress(record.address))) {
    throw new ProxyError(403, "The destination did not resolve to a permitted public address.");
  }
  return records[0];
}

function requestOnce(target, method, incomingHeaders) {
  return resolvePublicAddress(target.hostname).then((record) => new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };

    const pinnedLookup = (_hostname, options, callback) => {
      if (options && options.all) {
        callback(null, [{ address: record.address, family: net.isIP(record.address) }]);
      } else {
        callback(null, record.address, net.isIP(record.address));
      }
    };

    const request = https.request({
      protocol: "https:",
      hostname: target.hostname,
      port: 443,
      method,
      path: target.pathname + target.search,
      lookup: pinnedLookup,
      headers: {
        "User-Agent": "Spawn-Allowlisted-Preview/1.0",
        "Accept": incomingHeaders.accept || "*/*",
        "Accept-Language": incomingHeaders["accept-language"] || "en-GB,en;q=0.8",
        "Accept-Encoding": "identity",
        "Connection": "close"
      }
    }, (response) => {
      const chunks = [];
      let total = 0;

      response.on("data", (chunk) => {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          response.destroy();
          finish(new ProxyError(413, "This file is larger than the preview limit."));
          return;
        }
        chunks.push(chunk);
      });

      response.on("end", () => {
        finish(null, {
          statusCode: response.statusCode || 502,
          headers: response.headers,
          body: Buffer.concat(chunks)
        });
      });

      response.on("error", (error) => finish(error));
    });

    request.setTimeout(UPSTREAM_TIMEOUT_MS, () => {
      request.destroy(new ProxyError(504, "The destination took too long to respond."));
    });
    request.on("error", (error) => {
      if (error instanceof ProxyError) finish(error);
      else finish(new ProxyError(502, "The destination could not be reached."));
    });
    request.end();
  }));
}

async function fetchWithRedirects(startUrl, method, incomingHeaders) {
  let current = new URL(startUrl.href);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!isAllowedHost(current.hostname) || current.username || current.password ||
        (current.port && current.port !== "443")) {
      throw new ProxyError(403, "That destination is outside the permitted Spawn domain.");
    }
    current.protocol = "https:";
    current.port = "";
    const result = await requestOnce(current, method, incomingHeaders);
    const location = result.headers.location;
    const redirects = [301, 302, 303, 307, 308];
    if (redirects.includes(result.statusCode) && location) {
      if (hop === MAX_REDIRECTS) {
        throw new ProxyError(508, "Too many redirects.");
      }
      let next;
      try {
        next = new URL(location, current);
      } catch {
        throw new ProxyError(502, "The destination returned an invalid redirect.");
      }
      if (next.protocol !== "https:" && next.protocol !== "http:") {
        throw new ProxyError(403, "The destination returned an unsupported redirect.");
      }
      if (!isAllowedHost(next.hostname)) {
        throw new ProxyError(403, "The destination redirected outside spawn.co. That redirect was blocked.");
      }
      next.protocol = "https:";
      next.port = "";
      current = next;
      continue;
    }
    return { ...result, finalUrl: current };
  }
  throw new ProxyError(508, "Too many redirects.");
}

function proxiedPath(url) {
  return "/proxy/" + url.hostname.toLowerCase() + url.pathname + url.search + url.hash;
}

function rewriteResource(value, baseUrl) {
  const raw = String(value || "").trim();
  if (!raw || raw.startsWith("#") || /^(data:|blob:|javascript:|mailto:|tel:|about:)/i.test(raw)) {
    return value;
  }
  try {
    const resolved = new URL(raw, baseUrl);
    if ((resolved.protocol === "https:" || resolved.protocol === "http:") && isAllowedHost(resolved.hostname)) {
      return proxiedPath(resolved);
    }
  } catch {
    return value;
  }
  return value;
}

function rewriteCss(css, baseUrl) {
  return css.replace(/url\(\s*(["']?)(.*?)\1\s*\)/gi, (_match, quote, value) => {
    return "url(" + quote + rewriteResource(value, baseUrl) + quote + ")";
  });
}

function rewriteHtml(html, baseUrl) {
  let output = html.replace(/<base\b[^>]*>/gi, "");
  output = output.replace(/\b(href|src|action|formaction|poster|data)\s*=\s*(["'])(.*?)\2/gi,
    (_match, attribute, quote, value) => {
      return attribute + "=" + quote + rewriteResource(value, baseUrl) + quote;
    });
  output = output.replace(/\bsrcset\s*=\s*(["'])(.*?)\1/gi, (_match, quote, value) => {
    const rewritten = value.split(",").map((part) => {
      const bits = part.trim().split(/\s+/, 2);
      bits[0] = rewriteResource(bits[0], baseUrl);
      return bits.join(" ");
    }).join(", ");
    return "srcset=" + quote + rewritten + quote;
  });
  return rewriteCss(output, baseUrl);
}

function send(res, statusCode, body, contentType, extraHeaders = {}) {
  res.writeHead(statusCode, {
    "Content-Type": contentType || "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...extraHeaders
  });
  res.end(body);
}

function appHeaders() {
  return {
    "Content-Security-Policy": APP_CSP,
    "X-Frame-Options": "SAMEORIGIN"
  };
}

function proxyHeaders(contentType) {
  return {
    "Content-Type": contentType || "application/octet-stream",
    "Content-Security-Policy": PROXY_CSP,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  };
}

function parseProxyTarget(url) {
  const route = url.pathname.slice("/proxy/".length);
  const slash = route.indexOf("/");
  const host = (slash < 0 ? route : route.slice(0, slash)).toLowerCase();
  const pathname = slash < 0 ? "/" : route.slice(slash);
  if (!isAllowedHost(host)) {
    throw new ProxyError(403, "Only spawn.co and its subdomains are allowed.");
  }
  let target;
  try {
    target = new URL("https://" + host + pathname + url.search);
  } catch {
    throw new ProxyError(400, "That destination address is invalid.");
  }
  if (!isAllowedHost(target.hostname) || target.username || target.password ||
      (target.port && target.port !== "443")) {
    throw new ProxyError(403, "Only spawn.co and its subdomains are allowed.");
  }
  target.hash = "";
  return target;
}

async function handleProxy(req, res, url) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept",
      "Access-Control-Max-Age": "600",
      "Vary": "Origin"
    });
    return res.end();
  }

  try {
    const target = parseProxyTarget(url);
    const result = await fetchWithRedirects(target, req.method, req.headers);
    const upstreamType = String(result.headers["content-type"] || "application/octet-stream");
    const contentType = upstreamType.split(";")[0].toLowerCase();
    let body = result.body;

    if (req.method === "HEAD") body = Buffer.alloc(0);
    else if (contentType === "text/html" || contentType === "application/xhtml+xml") {
      body = Buffer.from(rewriteHtml(body.toString("utf8"), result.finalUrl), "utf8");
    } else if (contentType === "text/css") {
      body = Buffer.from(rewriteCss(body.toString("utf8"), result.finalUrl), "utf8");
    }

    send(res, result.statusCode, body, upstreamType, proxyHeaders(upstreamType));
  } catch (error) {
    const status = error instanceof ProxyError ? error.statusCode : 502;
    const message = error instanceof ProxyError ? error.message : "The proxy could not complete that request.";
    send(res, status, message, "text/plain; charset=utf-8", proxyHeaders("text/plain; charset=utf-8"));
  }
}

function safeStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new ProxyError(400, "Invalid path.");
  }
  const requested = decoded === "/" ? "/index.html" : decoded;
  const filePath = path.resolve(PUBLIC_DIR, "." + requested);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    throw new ProxyError(403, "Forbidden.");
  }
  return filePath;
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  } catch {
    return send(res, 400, "Bad request.");
  }

  if (url.pathname.startsWith("/proxy/")) {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      return send(res, 405, "This preview only forwards GET and HEAD requests. Forms and account actions are not relayed.");
    }
    return handleProxy(req, res, url);
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method not allowed.", "text/plain; charset=utf-8", appHeaders());
  }

  if (url.pathname === "/health") {
    return send(res, 200, JSON.stringify({
      ok: true,
      service: "spawn-domain-preview",
      allowed: ["spawn.co", "*.spawn.co"],
      forwarding: ["GET", "HEAD"],
      credentialsForwarded: false
    }), "application/json; charset=utf-8", appHeaders());
  }

  let filePath;
  try {
    filePath = safeStaticPath(url.pathname);
  } catch (error) {
    return send(res, error.statusCode || 400, error.message, "text/plain; charset=utf-8", appHeaders());
  }

  fs.readFile(filePath, (error, data) => {
    if (error) return send(res, 404, "Not found.", "text/plain; charset=utf-8", appHeaders());
    const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Security-Policy": APP_CSP,
      "X-Frame-Options": "SAMEORIGIN"
    });
    if (req.method === "HEAD") return res.end();
    res.end(data);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Spawn domain preview listening on port " + PORT);
});