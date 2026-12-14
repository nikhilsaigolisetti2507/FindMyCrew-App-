const http = require('http');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

if (config.resolver && Array.isArray(config.resolver.assetExts)) {
  if (!config.resolver.assetExts.includes('wasm')) {
    config.resolver.assetExts.push('wasm');
  }
}

const BACKEND_HOST = process.env.BACKEND_PROXY_HOST || '127.0.0.1';
const BACKEND_PORT = Number(process.env.BACKEND_PROXY_PORT || 8080);

function resolveBackendTargetParts() {
  const raw =
    process.env.EXPO_PUBLIC_BACKEND_PROXY_TARGET ||
    process.env.BACKEND_PROXY_TARGET ||
    `http://${BACKEND_HOST}:${BACKEND_PORT}`;
  try {
    const parsed = new URL(raw);
    return {
      host: parsed.hostname || BACKEND_HOST,
      port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
    };
  } catch {
    return { host: BACKEND_HOST, port: BACKEND_PORT };
  }
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
]);

function filterHeaders(rawHeaders) {
  const clean = {};
  for (const [key, value] of Object.entries(rawHeaders || {})) {
    const lower = key.toLowerCase();
    if (!HOP_BY_HOP_HEADERS.has(lower) && value !== undefined) {
      clean[key] = value;
    }
  }
  return clean;
}

function sendProxyUnavailable(res, url, targetPort = BACKEND_PORT) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const payload = JSON.stringify({
    status: 503,
    error: 'Service Unavailable',
    code: 'BACKEND_UNAVAILABLE',
    message: `Unable to reach the FindMyCrew Spring Boot backend on port ${targetPort}. Ensure the Spring Boot API is running.`,
    path: url,
  });
  res.writeHead(503, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function proxyApiRequest(req, res) {
  const { host: targetHost, port: targetPort } = resolveBackendTargetParts();
  const reqChunks = [];
  req.on('data', (chunk) => reqChunks.push(chunk));
  req.on('error', () => sendProxyUnavailable(res, req.url, targetPort));

  req.on('end', () => {
    const bodyBuffer = Buffer.concat(reqChunks);
    const headers = filterHeaders(req.headers);
    delete headers.host;
    delete headers['content-length'];
    headers.host = `${targetHost}:${targetPort}`;
    headers.connection = 'close';
    if (bodyBuffer.length > 0) {
      headers['content-length'] = String(bodyBuffer.length);
    }
    if (req.headers.host) {
      headers['x-forwarded-host'] = req.headers.host;
    }

    const proxyReq = http.request(
      {
        hostname: targetHost,
        port: targetPort,
        path: req.url,
        method: req.method,
        headers,
        agent: false,
        timeout: 12000,
      },
      (proxyRes) => {
        const resChunks = [];
        proxyRes.on('data', (chunk) => resChunks.push(chunk));
        proxyRes.on('error', () => sendProxyUnavailable(res, req.url, targetPort));
        proxyRes.on('end', () => {
          const resBody = Buffer.concat(resChunks);
          const resHeaders = filterHeaders(proxyRes.headers);
          delete resHeaders['content-length'];
          resHeaders['content-length'] = String(resBody.length);
          res.writeHead(proxyRes.statusCode || 502, resHeaders);
          res.end(resBody);
        });
      }
    );

    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error('Backend proxy request timed out'));
    });

    proxyReq.on('error', () => {
      sendProxyUnavailable(res, req.url, targetPort);
    });

    if (bodyBuffer.length > 0) {
      proxyReq.write(bodyBuffer);
    }
    proxyReq.end();
  });
}

const net = require('net');
const proxiedUpgradeServers = new WeakSet();

function attachWsUpgradeProxy(httpServer) {
  if (!httpServer || typeof httpServer.on !== 'function' || proxiedUpgradeServers.has(httpServer)) {
    return;
  }
  proxiedUpgradeServers.add(httpServer);

  const originalListeners = httpServer.listeners('upgrade').slice();
  httpServer.removeAllListeners('upgrade');

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = typeof req.url === 'string' ? req.url : '';
    if (reqUrl === '/ws' || reqUrl.startsWith('/ws?') || reqUrl.startsWith('/ws/')) {
      const { host, port } = resolveBackendTargetParts();
      const upstream = net.connect({ host, port }, () => {
        const lines = [`${req.method || 'GET'} ${reqUrl} HTTP/${req.httpVersion || '1.1'}`];
        const rawHeaders = Array.isArray(req.rawHeaders) ? req.rawHeaders : [];
        let sawHost = false;
        for (let i = 0; i < rawHeaders.length; i += 2) {
          const key = rawHeaders[i];
          const val = rawHeaders[i + 1];
          if (typeof key === 'string' && key.toLowerCase() === 'host') {
            sawHost = true;
            lines.push(`Host: ${host}:${port}`);
          } else if (typeof key === 'string' && typeof val === 'string') {
            lines.push(`${key}: ${val}`);
          }
        }
        if (!sawHost) {
          lines.push(`Host: ${host}:${port}`);
        }
        upstream.write(lines.join('\r\n') + '\r\n\r\n');
        if (head && head.length > 0) {
          upstream.write(head);
        }
        upstream.pipe(socket);
        socket.pipe(upstream);
      });

      const cleanup = () => {
        if (!upstream.destroyed) upstream.destroy();
        if (!socket.destroyed) socket.destroy();
      };
      upstream.on('error', cleanup);
      socket.on('error', cleanup);
      return;
    }

    for (const listener of originalListeners) {
      listener.call(httpServer, req, socket, head);
    }
  });
}

const existingEnhance = config.server?.enhanceMiddleware;

config.server = {
  ...config.server,
  enhanceMiddleware: (metroMiddleware, metroServer) => {
    const wrapped = existingEnhance
      ? existingEnhance(metroMiddleware, metroServer)
      : metroMiddleware;

    return (req, res, next) => {
      if (req && req.socket && req.socket.server) {
        attachWsUpgradeProxy(req.socket.server);
      }
      if (
        typeof req.url === 'string' &&
        (req.url === '/api' || req.url.startsWith('/api/'))
      ) {
        proxyApiRequest(req, res);
        return;
      }
      return wrapped(req, res, next);
    };
  },
};

module.exports = config;
