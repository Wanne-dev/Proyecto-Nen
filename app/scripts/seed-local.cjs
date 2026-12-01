/**
 * Datos ficticios funcionales para la instalacion local de BANCA NEN.
 * No elimina informacion existente, no envia correos y es idempotente.
 */
const path = require("path");
const fs = require("fs");

const backend = path.join(__dirname, "..", "backend");
const dotenv = require(path.join(backend, "node_modules", "dotenv"));
dotenv.config({ path: path.join(backend, ".env") });

const { Client } = require(path.join(backend, "node_modules", "pg"));
const bcrypt = require(path.join(backend, "node_modules", "bcrypt"));

const cfg = {
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || "banca_nen",
  password: String(process.env.DB_PASSWORD || "local-demo-only"),
  database: process.env.DB_NAME || "nen_demo_796ed55771",
};

const ADMIN = { email: "admin@example.com", pass: "NenAdmin2026*", role: "admin", first: "Admin", last: "NEN", doc: "ADM-NEN-2026" };
const MAIN = { email: "usuario@example.com", pass: "NenUser2026*", role: "user", first: "Usuario", last: "Principal", doc: "USR-NEN-2026" };
const EXTRA = Array.from({ length: 8 }, (_, i) => ({
  email: `usuario${i + 1}@example.com`,
  pass: "NenUser2026*",
  role: "user",
  first: `Usuario ${i + 1}`,
  last: "Demo",
  doc: `USR-MOCK-${String(i + 1).padStart(2, "0")}`,
}));
const PERSONAL = { email: "wanne.lopez.1@gmail.com", pass: "NenWanne2026*", role: "user", first: "Wanne", last: "Lopez", doc: "USR-LOCAL-WANNE" };

const ASSETS = [
  { symbol: "BTC", name: "Bitcoin", price: 110000, prev: 108500, volume: 42000, cap: 2170000000000, high: 111800, low: 107900 },
  { symbol: "ETH", name: "Ethereum", price: 4200, prev: 4080, volume: 310000, cap: 505000000000, high: 4280, low: 4020 },
  { symbol: "USDC", name: "USD Coin", price: 1, prev: 1, volume: 7800000, cap: 43000000000, high: 1.01, low: 0.99 },
];

async function upsertUser(db, u) {
  const found = await db.query("SELECT id FROM users WHERE email=$1", [u.email]);
  const hash = await bcrypt.hash(u.pass, 12);
  if (found.rowCount) {
    await db.query(
      `UPDATE users SET password_hash=$2, role=$3, first_name=$4, last_name=$5,
       email_verified=true, is_verified=true, account_status='active',
       failed_login_attempts=0, locked_until=NULL, updated_at=now() WHERE id=$1`,
      [found.rows[0].id, hash, u.role, u.first, u.last],
    );
    return found.rows[0].id;
  }
  const inserted = await db.query(
    `INSERT INTO users (email,password_hash,first_name,last_name,document_type,
     document_number,date_of_birth,phone,email_verified,phone_verified,is_verified,
     two_factor_enabled,failed_login_attempts,role,kyc_status,account_status,
     country,timezone,preferred_currency)
     VALUES ($1,$2,$3,$4,'cc',$5,'1995-01-01',NULL,true,false,true,false,0,$6,
     'verified','active','CO','America/Bogota','COP') RETURNING id`,
    [u.email, hash, u.first, u.last, u.doc, u.role],
  );
  return inserted.rows[0].id;
}

async function ensureWallet(db, userId, cop, usd) {
  await db.query(
    `INSERT INTO wallets (user_id,type,total_balance_usd) VALUES ($1,'main',0)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  const wallet = (await db.query("SELECT id FROM wallets WHERE user_id=$1", [userId])).rows[0].id;
  await db.query(
    `INSERT INTO wallet_balances (wallet_id,currency,balance,usd_rate)
     VALUES ($1,'COP',$2,0.00025) ON CONFLICT (wallet_id,currency) DO NOTHING`,
    [wallet, cop],
  );
  await db.query(
    `INSERT INTO wallet_balances (wallet_id,currency,balance,usd_rate)
     VALUES ($1,'USD',$2,1) ON CONFLICT (wallet_id,currency) DO NOTHING`,
    [wallet, usd],
  );
  await db.query(
    `INSERT INTO wallet_balances (wallet_id,currency,balance,usd_rate)
     VALUES ($1,'BTC',0.025,110000) ON CONFLICT (wallet_id,currency) DO NOTHING`,
    [wallet],
  );
  await db.query(
    `INSERT INTO wallet_balances (wallet_id,currency,balance,usd_rate)
     VALUES ($1,'ETH',0.4,4200) ON CONFLICT (wallet_id,currency) DO NOTHING`,
    [wallet],
  );
  await db.query(
    `INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  return wallet;
}

async function main() {
  const db = new Client(cfg);
  await db.connect();
  const table = (await db.query("SELECT to_regclass('public.users') AS t")).rows[0].t;
  if (!table) throw new Error("Falta el esquema. Ejecuta primero: npm --prefix app/backend run migration:run");

  const adminId = await upsertUser(db, ADMIN);
  const mainId = await upsertUser(db, MAIN);
  const personalId = await upsertUser(db, PERSONAL);
  const extraIds = [];
  for (const u of EXTRA) extraIds.push(await upsertUser(db, u));

  const adminWallet = await ensureWallet(db, adminId, 10000000, 5000);
  const mainWallet = await ensureWallet(db, mainId, 2000000, 500);
  await ensureWallet(db, personalId, 1500000, 375);
  for (const id of extraIds) await ensureWallet(db, id, 1000000, 250);

  await db.query(
    `UPDATE wallets w SET total_balance_usd = COALESCE((
       SELECT SUM(b.balance * b.usd_rate) FROM wallet_balances b WHERE b.wallet_id=w.id
     ),0), updated_at=now()`,
  );

  for (const a of ASSETS) {
    const change = a.price - a.prev;
    const pct = a.prev ? (change / a.prev) * 100 : 0;
    await db.query(
      `INSERT INTO assets (symbol,name,type,current_price,previous_close,daily_change,
       daily_change_percent,volume_24h,market_cap,high_24h,low_24h,is_active,description)
       VALUES ($1,$2,'crypto',$3,$4,$5,$6,$7,$8,$9,$10,true,$11)
       ON CONFLICT (symbol) DO UPDATE SET current_price=EXCLUDED.current_price,
       previous_close=EXCLUDED.previous_close, daily_change=EXCLUDED.daily_change,
       daily_change_percent=EXCLUDED.daily_change_percent, volume_24h=EXCLUDED.volume_24h,
       high_24h=EXCLUDED.high_24h, low_24h=EXCLUDED.low_24h, updated_at=now()`,
      [a.symbol, a.name, a.price, a.prev, change, pct, a.volume, a.cap, a.high, a.low,
       `Activo ficticio de demostracion: ${a.name}`],
    );
  }

  const assets = (await db.query("SELECT id,symbol,current_price FROM assets")).rows;
  const bySymbol = Object.fromEntries(assets.map((a) => [a.symbol, a]));
  const now = Date.now();
  for (const a of ASSETS) {
    const asset = bySymbol[a.symbol];
    for (let i = 23; i >= 0; i--) {
      const ts = new Date(now - i * 3600 * 1000);
      const wave = 1 + Math.sin((i + a.symbol.length) / 3) * 0.008 + (23 - i) * 0.00015;
      const close = Number((a.price * wave).toFixed(a.symbol === "USDC" ? 4 : 2));
      const open = Number((close * (1 - 0.002)).toFixed(a.symbol === "USDC" ? 4 : 2));
      const high = Number((Math.max(open, close) * 1.003).toFixed(a.symbol === "USDC" ? 4 : 2));
      const low = Number((Math.min(open, close) * 0.997).toFixed(a.symbol === "USDC" ? 4 : 2));
      await db.query(
        `INSERT INTO market_prices (asset_id,timeframe,"timestamp",open_price,high_price,
         low_price,close_price,volume,trade_count)
         VALUES ($1,'1h',$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (asset_id,timeframe,"timestamp") DO NOTHING`,
        [asset.id, ts, open, high, low, close, Math.round(a.volume / 24), 120 + i * 3],
      );
    }
  }

  const existingTx = (await db.query("SELECT count(*)::int n FROM transactions WHERE user_id=$1", [mainId])).rows[0].n;
  if (existingTx === 0) {
    const tx = [
      ["deposit", "completed", 2000000, "COP", 500, 0, "COP", "Deposito virtual inicial", "DEMO-COP-001", 7],
      ["deposit", "completed", 500, "USD", 500, 0, "USD", "Deposito virtual en USD", "DEMO-USD-001", 6],
      ["trade_buy", "completed", 0.002, "BTC", 220, 1.1, "USD", "Compra simulada de BTC", "DEMO-BTC-001", 5],
      ["trade_buy", "completed", 0.05, "ETH", 210, 1.05, "USD", "Compra simulada de ETH", "DEMO-ETH-001", 4],
      ["trade_sell", "completed", 0.001, "BTC", 111, 0.55, "USD", "Venta simulada de BTC", "DEMO-BTC-002", 3],
      ["fee", "completed", 2.5, "USD", 2.5, 0, "USD", "Comision simulada de operacion", "DEMO-FEE-001", 2],
      ["deposit", "completed", 500000, "COP", 125, 0, "COP", "Recarga virtual de prueba", "DEMO-COP-002", 1],
    ];
    for (const t of tx) {
      const [type, status, amount, currency, amountUsd, fee, feeCurrency, description, ref, days] = t;
      await db.query(
        `INSERT INTO transactions (wallet_id,user_id,type,status,amount,currency,amount_usd,
         fee,fee_currency,description,reference_id,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (reference_id) DO NOTHING`,
        [mainWallet, mainId, type, status, amount, currency, amountUsd, fee, feeCurrency,
         description, ref, new Date(now - days * 86400000)],
      );
    }
  }

  const existingOrders = (await db.query("SELECT count(*)::int n FROM orders WHERE user_id=$1", [mainId])).rows[0].n;
  if (existingOrders === 0) {
    const orders = [
      ["BTC", "market", "buy", "filled", 109500, 0.002, 0.002, 109500, 219, 3],
      ["ETH", "limit", "buy", "filled", 4180, 0.05, 0.05, 4180, 209, 2],
      ["BTC", "limit", "sell", "filled", 111000, 0.001, 0.001, 111000, 111, 1],
      ["USDC", "market", "buy", "filled", 1, 100, 100, 1, 100, 0],
    ];
    for (const o of orders) {
      const [symbol, type, side, status, price, qty, filled, avg, total, days] = o;
      await db.query(
        `INSERT INTO orders (user_id,symbol,type,side,status,price,quantity,filled_quantity,
         avg_fill_price,executed_total_usd,quote_source,time_in_force,commission,
         ia_score,ia_explanation,ia_risk_level,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'kraken','GTC',0,0.42,
         $11,'low',$12,$12)`,
        [mainId, symbol, type, side, status, price, qty, filled, avg, total,
         JSON.stringify({ method: "simulated", source: "datos ficticios locales" }),
         new Date(now - days * 86400000)],
      );
    }
  }

  const existingNotif = (await db.query("SELECT count(*)::int n FROM notifications WHERE user_id=$1", [mainId])).rows[0].n;
  if (existingNotif === 0) {
    const notifs = [
      ["system", "Bienvenido a BANCA NEN", "Tu cuenta local esta lista. Los saldos y movimientos son ficticios.", "normal", "/dashboard", 6],
      ["security", "Sesion protegida", "Se detecto un inicio de sesion desde este equipo. Si no fuiste tu, cierra sesion.", "high", "/configuracion", 5],
      ["transaction", "Deposito virtual recibido", "Se registraron COP 2.000.000 en tu billetera de prueba.", "normal", "/billetera", 4],
      ["trading", "Orden simulada ejecutada", "Tu compra de 0,002 BTC se ejecuto correctamente.", "normal", "/trading", 3],
    ];
    for (const n of notifs) {
      const [type, title, message, priority, actionUrl, days] = n;
      await db.query(
        `INSERT INTO notifications (user_id,type,title,message,read,action_url,priority,created_at)
         VALUES ($1,$2,$3,$4,false,$5,$6,$7)`,
        [mainId, type, title, message, actionUrl, priority, new Date(now - days * 86400000)],
      );
    }
  }

  const counts = {};
  for (const t of ["users", "wallets", "wallet_balances", "assets", "market_prices", "transactions", "orders", "notifications"]) {
    counts[t] = (await db.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n;
  }
  const total = (await db.query("SELECT COALESCE(SUM(total_balance_usd),0)::numeric(18,2) s FROM wallets")).rows[0].s;
  console.log("DATOS_LOCALES_OK");
  console.log("USUARIOS:", counts.users, "BILLETERAS:", counts.wallets, "SALDOS:", counts.wallet_balances);
  console.log("ACTIVOS:", counts.assets, "VELAS:", counts.market_prices);
  console.log("TRANSACCIONES:", counts.transactions, "ORDENES:", counts.orders, "NOTIFICACIONES:", counts.notifications);
  console.log("SALDO_TOTAL_USD:", total);
  await db.end();
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
