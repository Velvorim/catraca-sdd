import { q } from './db.js';
import { hashPassword } from './auth.js';

export const SEED_USERS = [
  { id: 'usr_org_a', name: 'Organizadora A', email: 'organizador.a@catraca.dev', role: 'organizer' },
  { id: 'usr_org_b', name: 'Organizador B', email: 'organizador.b@catraca.dev', role: 'organizer' },
  { id: 'usr_part', name: 'Participante Seed', email: 'participante@catraca.dev', role: 'participant' },
];
export const SEED_PASSWORD = 'catraca123';

// Idempotente: roda a cada boot; reaplica nome, papel e senha sem duplicar.
export async function seed() {
  for (const u of SEED_USERS) {
    await q(
      `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash`,
      [u.id, u.name, u.email, hashPassword(SEED_PASSWORD), u.role]
    );
  }
}
