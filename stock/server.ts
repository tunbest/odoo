import express from "express";
import path from "path";
import dotenv from "dotenv";
import crypto from "crypto";

dotenv.config();
const pool = require("./backend/db.js");
const authRoutes = require("./backend/routes/auth.js");
const clientRoutes = require("./backend/routes/clients.js");
const productRoutes = require("./backend/routes/products.js");
const roomRoutes = require("./backend/routes/rooms.js");
const movementRoutes = require("./backend/routes/movements.js");
const locationRoutes = require("./backend/routes/locations.js");
const invoiceRoutes = require("./backend/routes/invoices.js");
const contractsRoutes = require("./backend/routes/contracts.js");
const settingsRoutes = require("./backend/routes/settings.js");
const paymentsRoutes = require("./backend/routes/payments.js");
const permissionsRoutes = require("./backend/routes/permissions.js");

type AuthUser = { id: string; email: string; role: string; permissions: Record<string, boolean> };
type AuthRequest = express.Request & { authUser?: AuthUser };

function verifyToken(token: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32 || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[a-f0-9]{64}$/i.test(parts[1])) return null;
  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(parts[1], "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Date.now() || !payload.id) return null;
    return payload;
  } catch { return null; }
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const publicSigningAttempts = new Map<string, { count: number; resetAt: number }>();
function loginRateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const key = `${req.ip || "unknown"}:${String((req.body as any)?.email || "").trim().toLowerCase().slice(0, 254)}`;
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return next();
  }
  if (entry.count >= 8) {
    res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
    return res.status(429).json({ message: "Trop de tentatives. Réessayez dans quelques minutes." });
  }
  entry.count += 1;
  next();
}
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of loginAttempts) if (value.resetAt <= now) loginAttempts.delete(key);
  for (const [key, value] of publicSigningAttempts) if (value.resetAt <= now) publicSigningAttempts.delete(key);
}, 5 * 60 * 1000).unref();

function publicSigningRateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = publicSigningAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    publicSigningAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return next();
  }
  if (entry.count >= 30) {
    res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
    return res.status(429).json({ message: "Trop de consultations ou tentatives de signature. Réessayez plus tard." });
  }
  entry.count += 1;
  next();
}

function parsePermissions(value: unknown): Record<string, boolean> {
  if (!value) return {};
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  if (typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, boolean>;
}

const readAccess: Record<string, string[]> = {
  "/clients": ["clients", "stock", "factures", "contrats", "reglements", "reports"],
  "/products": ["products", "stock", "locations", "reports"],
  "/rooms": ["rooms", "stock", "locations", "reports"],
  "/locations": ["locations", "stock", "reports"],
  "/movements": ["stock", "reports", "factures"],
  "/invoices": ["factures", "reports"],
  "/payments": ["reglements", "factures", "reports"],
  "/contracts": ["contrats", "reports"],
};
const writeAccess: Record<string, string> = {
  "/clients": "clients",
  "/products": "products",
  "/rooms": "rooms",
  "/locations": "locations",
  "/movements": "stock",
  "/invoices": "factures",
  "/payments": "reglements",
  "/contracts": "contrats",
};

function matchingPrefix(pathname: string, prefixes: string[]) {
  return prefixes.sort((a, b) => b.length - a.length).find(prefix => pathname === prefix || pathname.startsWith(prefix + "/"));
}

async function startServer() {
  if (process.env.NODE_ENV === "production" && !process.env.DB_HOST) {
    throw new Error("DB_HOST is required in production; local JSON fallback is disabled.");
  }
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }

  const app = express();
  const PORT = Number(process.env.PORT || 3500);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: https: capacitor:; frame-src 'self' blob:;"
    );
    next();
  });

  const allowedOrigins = new Set(
    (process.env.APP_ORIGINS || (process.env.NODE_ENV === "production" ? "capacitor://localhost" : "capacitor://localhost,http://localhost,http://localhost:3500,http://127.0.0.1:3500"))
      .split(",").map(value => value.trim()).filter(Boolean)
  );
  if (process.env.FRONTEND_URL) {
    try { allowedOrigins.add(new URL(process.env.FRONTEND_URL).origin); } catch { /* invalid optional URL is ignored */ }
  }
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin) {
      let isSameOrigin = false;
      try {
        // Cloudflare terminates HTTPS before forwarding to this HTTP container.
        // Compare hostnames rather than req.protocol so the public HTTPS origin
        // is still recognized as same-origin behind the tunnel.
        const originUrl = new URL(origin);
        const requestHost = (req.get("host") || "").toLowerCase();
        isSameOrigin = originUrl.host.toLowerCase() === requestHost;
      } catch {
        return res.status(403).json({ message: "Origine non autorisée." });
      }

      if (!isSameOrigin && !allowedOrigins.has(origin)) {
        return res.status(403).json({ message: "Origine non autorisée." });
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  app.use(express.json({ limit: "5mb", strict: true }));
  app.get("/health", (_req, res) => res.status(200).json({ ok: true, service: "stock", timestamp: new Date().toISOString() }));
  app.use("/api/auth/login", loginRateLimit);
  app.use("/api/contracts/public", publicSigningRateLimit);

  app.use("/api", async (req: AuthRequest, res, next) => {
    const isPublicLogin = req.path === "/auth/login" && req.method === "POST";
    const isPublicContractRead = req.path.startsWith("/contracts/public/") && req.path.split("/").length === 4 && req.method === "GET";
    const isPublicContractSign = req.path.startsWith("/contracts/public/") && req.path.split("/").length === 5 && req.path.endsWith("/sign") && req.method === "PUT";
    if (isPublicLogin || isPublicContractRead || isPublicContractSign) return next();
    const header = req.headers.authorization || "";
    const tokenPayload = header.startsWith("Bearer ") ? verifyToken(header.slice(7)) : null;
    if (!tokenPayload) return res.status(401).json({ message: "Session invalide ou expirée. Veuillez vous reconnecter." });

    try {
      // Re-read the user on every request so deleted accounts and changed roles take effect immediately.
      const result = await pool.query("SELECT id, email, role, permissions FROM users WHERE id = $1 LIMIT 1", [tokenPayload.id]);
      const row = result.rows[0];
      if (!row) return res.status(401).json({ message: "Compte désactivé. Veuillez vous reconnecter." });
      const currentUser: AuthUser = { id: row.id, email: row.email, role: row.role, permissions: parsePermissions(row.permissions) };
      req.authUser = currentUser;

      const adminOnly = req.path.startsWith("/users") || req.path.startsWith("/permissions") ||
        req.path.startsWith("/settings/db-config") || req.path.startsWith("/settings/test-db-connection") ||
        req.path === "/settings/reset-data";
      if (adminOnly && currentUser.role !== "admin") {
        return res.status(403).json({ message: "Accès réservé à l'administrateur." });
      }
      const method = req.method.toUpperCase();
      const isRead = method === "GET" || method === "HEAD";
      const isAuthMe = req.path === "/auth/me" && isRead;
      const isAdminRoute = req.path.startsWith("/users") || req.path.startsWith("/permissions") ||
        req.path.startsWith("/settings/db-config") || req.path.startsWith("/settings/test-db-connection") ||
        req.path === "/settings/reset-data";
      if (isAdminRoute && currentUser.role !== "admin") {
        return res.status(403).json({ message: "Accès réservé à l'administrateur." });
      }
      if (!isAuthMe && !isAdminRoute) {
        if (req.path === "/settings" || req.path === "/settings/") {
          if (!isRead && currentUser.role !== "admin") {
            return res.status(403).json({ message: "Modification réservée à l'administrateur." });
          }
          if (!isRead && currentUser.role === "admin") return next();
        } else {
          const route = matchingPrefix(req.path, Object.keys(isRead ? readAccess : writeAccess));
          if (!route) return res.status(403).json({ message: "Route API non autorisée : aucune permission déclarée." });
          if (currentUser.role !== "admin") {
            const requiredPages = isRead ? readAccess[route] : [writeAccess[route]];
            if (!requiredPages?.some(page => currentUser.permissions[page] === true)) {
              return res.status(403).json({ message: "Vous ne disposez pas des droits nécessaires pour cette rubrique." });
            }
          }
        }
      }
      next();
    } catch (error) {
      console.error("Authentication middleware error:", error);
      res.status(503).json({ message: "Service temporairement indisponible." });
    }
  });

  app.use("/api", authRoutes);
  app.use("/api/clients", clientRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/rooms", roomRoutes);
  app.use("/api/movements", movementRoutes);
  app.use("/api/locations", locationRoutes);
  app.use("/api/invoices", invoiceRoutes);
  app.use("/api/contracts", contractsRoutes);
  app.use("/api/settings", settingsRoutes);
  app.use("/api/payments", paymentsRoutes);
  app.use("/api/permissions", permissionsRoutes);

  // The database schema must finish initializing before the app accepts requests.
  await pool.ready;
  await pool.query("SELECT 1");

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, { index: false, maxAge: "1d" }));
    app.get("*all", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
  }

  app.use((_req, res) => res.status(404).json({ message: "Ressource introuvable." }));
  app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("Unhandled request error:", error);
    if (res.headersSent) return;
    res.status(error?.status === 413 ? 413 : 500).json({ message: error?.status === 413 ? "Requête trop volumineuse." : "Erreur interne du serveur." });
  });

  const server = app.listen(PORT, "0.0.0.0", () => console.log(`Stock app listening on 0.0.0.0:${PORT}`));
  const shutdown = () => server.close(() => {
    Promise.resolve(pool.end?.()).finally(() => process.exit(0));
  });
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer().catch((error) => {
  console.error("Fatal startup error:", error);
  process.exit(1);
});
