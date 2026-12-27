import path from "node:path";
import { reviewVerification, VERIFICATION_REJECTION_REASONS } from "./admin.mjs";
import { normalizePhone } from "./auth.mjs";
import { openDb } from "./db.mjs";

const rootDir = path.resolve(import.meta.dirname, "..");
const dbPath = process.env.DB_PATH || path.join(rootDir, "data", "a-boleia.db");
const db = openDb(dbPath);

const [command, ...args] = process.argv.slice(2);

function fail(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function findUserByPhone(rawPhone) {
  const phone = normalizePhone(rawPhone ?? "");
  if (!phone) fail("número inválido. Usa o formato +2449XXXXXXXX ou 9XXXXXXXX.");
  const user = db.prepare("SELECT * FROM users WHERE phone = ?").get(phone);
  if (!user) fail(`nenhum utilizador registado com o número ${phone}.`);
  return user;
}

function usage() {
  console.log(`Uso: npm run cli -- <comando>

Comandos:
  make-admin <telefone>            Torna um utilizador administrador
  remove-admin <telefone>          Remove permissões de administrador
  pending                          Lista pedidos de verificação pendentes
  approve <verification_id>        Aprova um pedido de verificação
  reject <verification_id> [motivo] Rejeita um pedido de verificação
                                   Motivos: ${VERIFICATION_REJECTION_REASONS.join(", ")}
  users                            Lista utilizadores registados

Base de dados: ${dbPath}`);
}

try {
  switch (command) {
    case "make-admin": {
      const user = findUserByPhone(args[0]);
      db.prepare("UPDATE users SET is_admin = 1, updated_at = ? WHERE user_id = ?").run(
        new Date().toISOString(),
        user.user_id,
      );
      console.log(`✓ ${user.phone} (${user.user_id}) é agora administrador.`);
      break;
    }
    case "remove-admin": {
      const user = findUserByPhone(args[0]);
      db.prepare("UPDATE users SET is_admin = 0, updated_at = ? WHERE user_id = ?").run(
        new Date().toISOString(),
        user.user_id,
      );
      console.log(`✓ ${user.phone} (${user.user_id}) deixou de ser administrador.`);
      break;
    }
    case "pending": {
      const rows = db
        .prepare(
          `SELECT v.*, u.full_name, u.phone FROM verifications v
           JOIN users u ON u.user_id = v.user_id
           WHERE v.status = 'pending' ORDER BY v.submitted_at ASC`,
        )
        .all();
      if (rows.length === 0) {
        console.log("Não há pedidos de verificação pendentes.");
        break;
      }
      for (const row of rows) {
        console.log(
          `${row.verification_id} | ${row.phone} | ${row.full_name || "(sem nome)"} | ${row.level} | ${row.submitted_at}`,
        );
      }
      break;
    }
    case "approve": {
      if (!args[0]) fail("indica o verification_id.");
      const result = reviewVerification(db, { verificationId: args[0], action: "approve", reviewerId: null });
      console.log(`✓ Verificação ${args[0]} aprovada. Válida até ${result.expires_at}.`);
      break;
    }
    case "reject": {
      if (!args[0]) fail("indica o verification_id.");
      const reason = args[1] ?? null;
      reviewVerification(db, { verificationId: args[0], action: "reject", reason, reviewerId: null });
      console.log(`✓ Verificação ${args[0]} rejeitada${reason ? ` (${reason})` : ""}.`);
      break;
    }
    case "users": {
      const rows = db
        .prepare(
          `SELECT u.user_id, u.phone, u.full_name, u.role, u.is_admin, u.verification_status, u.verification_level,
                  (SELECT COUNT(*) FROM rides r WHERE r.driver_id = u.user_id) AS rides_total
           FROM users u ORDER BY u.created_at ASC`,
        )
        .all();
      for (const row of rows) {
        console.log(
          `${row.user_id} | ${row.phone} | ${row.full_name || "(sem nome)"} | ${row.role} | verificação: ${row.verification_status}/${row.verification_level} | admin: ${row.is_admin ? "sim" : "não"} | boleias: ${row.rides_total}`,
        );
      }
      break;
    }
    default:
      usage();
      break;
  }
} finally {
  db.close();
}
