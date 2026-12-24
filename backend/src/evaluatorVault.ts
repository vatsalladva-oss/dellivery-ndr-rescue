import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import type Database from 'better-sqlite3';
import { HttpError } from './middleware/errorHandler';

const unavailable = () => new HttpError(503,'CREDENTIALS_UNAVAILABLE','Evaluator credentials unavailable');

export class EvaluatorVault {
  private readonly master?: Buffer;

  constructor(private db: Database.Database, encoded?: string) {
    if (encoded && /^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
      this.master = Buffer.from(encoded,'base64');
    }
  }

  private key(purpose: string) {
    if (!this.master) throw unavailable();
    return createHmac('sha256',this.master).update('eval/v1/' + purpose).digest();
  }

  tenant(token: string) {
    return 'eval:' + createHmac('sha256',this.key('tenant')).update(token).digest('hex');
  }

  save(tenant: string, token: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm',this.key('storage'),iv);
    cipher.setAAD(Buffer.from(tenant));
    const encrypted = Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
    this.db.prepare(`INSERT INTO evaluator_credentials VALUES (?,?,?,?)
      ON CONFLICT(tenant_id) DO UPDATE SET nonce=excluded.nonce,ciphertext=excluded.ciphertext,tag=excluded.tag`)
      .run(tenant,iv,encrypted,cipher.getAuthTag());
  }

  read(tenant: string) {
    const row = this.db.prepare('SELECT * FROM evaluator_credentials WHERE tenant_id=?')
      .get(tenant) as {nonce: Buffer; ciphertext: Buffer; tag: Buffer} | undefined;
    if (!row) throw unavailable();
    try {
      const decipher = createDecipheriv('aes-256-gcm',this.key('storage'),row.nonce);
      decipher.setAAD(Buffer.from(tenant));
      decipher.setAuthTag(row.tag);
      const token = Buffer.concat([decipher.update(row.ciphertext),decipher.final()]).toString('utf8');
      if (this.tenant(token) !== tenant) throw unavailable();
      return token;
    } catch {
      throw unavailable();
    }
  }
}
