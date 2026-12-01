const path = require("path");
const fs = require("fs");

const backend = path.join(__dirname, "..", "backend");
const dotenv = require(path.join(backend, "node_modules", "dotenv"));
dotenv.config({ path: path.join(backend, ".env") });
const speakeasy = require(path.join(backend, "node_modules", "speakeasy"));
const { Client } = require(path.join(backend, "node_modules", "pg"));

const base = process.env.LOCAL_API || "http://127.0.0.1:3000";
const email = "admin@example.com";
const password = "NenAdmin2026*";
const secretPath = path.join(backend, ".local", "admin-2fa-secret.txt");

function readSecret() {
  if (!fs.existsSync(secretPath)) return "";
  return fs.readFileSync(secretPath, "utf8").trim();
}

async function loginAdmin(twoFactorCode) {
  const body = { email, password };
  if (twoFactorCode) body.twoFactorCode = twoFactorCode;
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return { res, data, cookie: cookies.map((c) => c.split(";")[0]).join("; ") };
}

async function clearAdmin2fa() {
  const c = new Client({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || "banca_nen",
    password: String(process.env.DB_PASSWORD || "local-demo-only"),
    database: process.env.DB_NAME || "nen_demo_796ed55771",
  });
  await c.connect();
  await c.query(
    `UPDATE users SET two_factor_enabled=false, two_factor_secret=NULL,
     two_factor_pending=NULL, two_factor_pending_session=NULL,
     two_factor_pending_expires=NULL, two_factor_last_step=NULL
     WHERE email=$1`,
    [email],
  );
  await c.end();
}

async function main() {
  let login = await loginAdmin();
  if (!login.res.ok) throw new Error(`Login admin fallo: ${login.res.status} ${login.data.message || ""}`);

  if (login.data?.data?.requiresTwoFactor) {
    const secret = readSecret();
    if (secret) {
      const code = speakeasy.totp({ secret, encoding: "base32" });
      const verify = await loginAdmin(code);
      if (verify.res.ok) {
        console.log("2FA_ADMIN=YA_CONFIGURADO");
        return;
      }
    }
    console.log("2FA_ADMIN=REGENERANDO");
    await clearAdmin2fa();
    login = await loginAdmin();
    if (!login.res.ok) throw new Error(`Login admin tras reiniciar 2FA fallo: ${login.res.status}`);
    if (login.data?.data?.requiresTwoFactor) throw new Error("No se pudo reiniciar el 2FA del admin.");
  }

  if (!login.cookie) throw new Error("El login no devolvio cookie de sesion.");
  const setup = await fetch(`${base}/api/v1/auth/2fa/setup`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: login.cookie },
    body: JSON.stringify({ password }),
  });
  const setupData = await setup.json();
  if (!setup.ok) throw new Error(`Setup 2FA fallo: ${setup.status} ${setupData.message || ""}`);
  const secret = setupData?.data?.secret;
  if (!secret) throw new Error("Setup 2FA no devolvio secreto.");

  const code = speakeasy.totp({ secret, encoding: "base32" });
  const confirm = await fetch(`${base}/api/v1/auth/2fa/confirm`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: login.cookie },
    body: JSON.stringify({ code }),
  });
  const confirmData = await confirm.json();
  if (!confirm.ok) throw new Error(`Confirmacion 2FA fallo: ${confirm.status} ${confirmData.message || ""}`);

  fs.mkdirSync(path.dirname(secretPath), { recursive: true });
  fs.writeFileSync(secretPath, secret.trim(), "utf8");
  console.log("2FA_ADMIN=CONFIGURADO");
}

main().catch((e) => {
  console.error("2FA_ERROR:", e.message);
  process.exit(1);
});
