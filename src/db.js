import pg from 'pg';
import crypto from 'node:crypto';
const { Pool } = pg;
export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8, idleTimeoutMillis: 30000 });

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL,
      role text NOT NULL DEFAULT 'member', email_verified boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT true;
    CREATE TABLE IF NOT EXISTS oauth_identities (
      id bigserial PRIMARY KEY,
      provider text NOT NULL CHECK (provider IN ('google','github')),
      provider_user_id text NOT NULL,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(provider,provider_user_id),
      UNIQUE(provider,user_id)
    );
    DO $spendguard$
    DECLARE provider_check_name text;
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid='oauth_identities'::regclass AND contype='c'
          AND pg_get_constraintdef(oid) LIKE '%github%'
      ) THEN
        SELECT conname INTO provider_check_name FROM pg_constraint
        WHERE conrelid='oauth_identities'::regclass AND contype='c'
          AND pg_get_constraintdef(oid) LIKE '%provider%';
        IF provider_check_name IS NOT NULL THEN
          EXECUTE format('ALTER TABLE oauth_identities DROP CONSTRAINT %I',provider_check_name);
        END IF;
        ALTER TABLE oauth_identities ADD CONSTRAINT oauth_identities_provider_check CHECK (provider IN ('google','github'));
      END IF;
    END $spendguard$;
    CREATE INDEX IF NOT EXISTS oauth_identities_user_idx ON oauth_identities(user_id);
    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      organization_name text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS email_verification_user_idx ON email_verification_tokens(user_id);
    CREATE TABLE IF NOT EXISTS organization_invitations (
      id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      email text NOT NULL, role text NOT NULL, token_hash text UNIQUE NOT NULL,
      invited_by uuid NOT NULL REFERENCES users(id), expires_at timestamptz NOT NULL,
      accepted_at timestamptz, accepted_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS organization_invitations_org_idx ON organization_invitations(org_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS orgs (
      id uuid PRIMARY KEY, name text NOT NULL, owner_id uuid NOT NULL REFERENCES users(id),
      status text NOT NULL DEFAULT 'active', monthly_limit numeric(20,6) NOT NULL DEFAULT 1000,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS memberships (
      org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role text NOT NULL DEFAULT 'owner', PRIMARY KEY(org_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS agents (
      id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      name text NOT NULL, team text NOT NULL DEFAULT 'Default', environment text NOT NULL DEFAULT 'demo',
      wallet text, daily_limit numeric(20,6) NOT NULL DEFAULT 25,
      monthly_limit numeric(20,6) NOT NULL DEFAULT 300,
      max_payment numeric(20,6) NOT NULL DEFAULT 2,
      allowed_payees jsonb NOT NULL DEFAULT '[]'::jsonb,
      status text NOT NULL DEFAULT 'active', gateway_token_hash text, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS policies (
      id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      agent_id uuid REFERENCES agents(id) ON DELETE CASCADE,
      version integer NOT NULL, document jsonb NOT NULL, digest text NOT NULL,
      created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(org_id,agent_id,version)
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      agent_id uuid NOT NULL REFERENCES agents(id), amount numeric(20,6) NOT NULL,
      currency text NOT NULL DEFAULT 'USD', payee text NOT NULL, network text NOT NULL DEFAULT 'demo',
      status text NOT NULL, decision text NOT NULL, reason text NOT NULL,
      idempotency_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(org_id,idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS audit (
      id bigserial PRIMARY KEY, org_id uuid REFERENCES orgs(id) ON DELETE CASCADE,
      actor_id uuid REFERENCES users(id), action text NOT NULL, target_type text,
      target_id text, details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS gateway_events (
      id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      event_key text NOT NULL, event_type text NOT NULL, payload jsonb NOT NULL, agent_id uuid REFERENCES agents(id) ON DELETE CASCADE,
      stream_id text, sequence_no bigint, received_at timestamptz NOT NULL DEFAULT now(), UNIQUE(org_id,event_key)
    );
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS gateway_token_hash text;
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS reported_version text;
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS runtime_status text;
    CREATE TABLE IF NOT EXISTS agent_enrollment_tokens (
      token_hash text PRIMARY KEY,
      agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      used_at timestamptz,
      created_by uuid NOT NULL REFERENCES users(id),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS agent_enrollment_agent_idx
      ON agent_enrollment_tokens(agent_id,created_at DESC);
    ALTER TABLE gateway_events ADD COLUMN IF NOT EXISTS agent_id uuid REFERENCES agents(id) ON DELETE CASCADE;
    ALTER TABLE gateway_events ADD COLUMN IF NOT EXISTS stream_id text;
    ALTER TABLE gateway_events ADD COLUMN IF NOT EXISTS sequence_no bigint;
    CREATE UNIQUE INDEX IF NOT EXISTS gateway_agent_stream_seq_uq ON gateway_events(agent_id,stream_id,sequence_no);
    CREATE TABLE IF NOT EXISTS gateway_stream_cursors (
      agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE, stream_id text NOT NULL,
      acknowledged_seq bigint NOT NULL DEFAULT 0, PRIMARY KEY(agent_id,stream_id)
    );
    CREATE TABLE IF NOT EXISTS gateway_batches (
      agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE, stream_id text NOT NULL,
      after_seq bigint NOT NULL, end_seq bigint NOT NULL, digest text NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(agent_id,stream_id,after_seq)
    );
    CREATE INDEX IF NOT EXISTS tx_org_created_idx ON transactions(org_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS audit_org_created_idx ON audit(org_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS agents_org_idx ON agents(org_id);
  `);
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
  if (!email || password.length < 14) throw new Error('Bootstrap admin email and password (minimum 14 chars) are required');
  const found = await pool.query('SELECT id FROM users WHERE email=$1', [email]);
  if (!found.rowCount) {
    const id = crypto.randomUUID();
    const hash = await hashPassword(password);
    await pool.query('INSERT INTO users(id,email,password_hash,role) VALUES($1,$2,$3,$4)', [id,email,hash,'platform_admin']);
    console.log(`Bootstrap platform admin created: ${email}`);
  }
}
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(e,k)=>e?reject(e):resolve(k)));
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}
export async function verifyPassword(password, stored) {
  const [s,k] = stored.split(':');
  if (!s || !k) return false;
  const key = await new Promise((resolve,reject)=>crypto.scrypt(password,Buffer.from(s,'hex'),64,(e,v)=>e?reject(e):resolve(v)));
  return crypto.timingSafeEqual(key,Buffer.from(k,'hex'));
}
export async function audit(orgId, actorId, action, targetType=null, targetId=null, details={}) {
  await pool.query('INSERT INTO audit(org_id,actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5,$6)',
    [orgId,actorId,action,targetType,targetId,JSON.stringify(details)]);
}
