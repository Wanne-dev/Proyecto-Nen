const path = require("path");
const fs = require("fs");

const backend = path.join(__dirname, "..", "backend");
const secretPath = path.join(backend, ".local", "admin-2fa-secret.txt");

if (!fs.existsSync(secretPath)) {
  console.error("No existe el secreto 2FA local. Ejecuta primero INICIAR-LOCAL.bat.");
  process.exit(1);
}

const secret = fs.readFileSync(secretPath, "utf8").trim();
if (!secret) {
  console.error("El secreto 2FA local esta vacio.");
  process.exit(1);
}

const speakeasy = require(path.join(backend, "node_modules", "speakeasy"));
const code = speakeasy.totp({ secret, encoding: "base32" });
const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`Codigo 2FA admin: ${code}`);
console.log(`Valido por ~${remaining} segundos.`);
console.log("Usuario: admin@example.com");
