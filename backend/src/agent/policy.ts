import type Database from 'better-sqlite3';
import type { Session } from './store';

export function allowed(db: Database.Database, tenant: string, s: Session, action?: string) {
  const rule = db.prepare('SELECT * FROM brand_configurations WHERE tenant_id=? AND brand_name=?')
    .get(tenant,s.brand) as { languages:string; allow_reattempt:number; allow_address_update:number; allow_cod_to_prepaid:number } | undefined;
  if (!rule || action === 'opt_out') return true;
  if (!rule.languages.split(',').includes(s.data.language)) return false;
  if (action === 'reattempt') return !!rule.allow_reattempt;
  if (action === 'address_update') return !!rule.allow_address_update;
  if (action === 'payment_mode') return !!rule.allow_cod_to_prepaid;
  return true;
}
