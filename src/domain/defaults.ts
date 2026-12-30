import { ensureSystemAccounts, makeAccount } from './ledger';
import type { Account } from './types';

interface CatDef {
  name: string;
  icon: string;
  nature?: 'fixed' | 'variable';
  essential?: boolean;
  subs?: string[];
}

const EXPENSES: CatDef[] = [
  { name: 'Vivienda', icon: '⌂', nature: 'fixed', essential: true, subs: ['Renta o hipoteca', 'Mantenimiento', 'Predial'] },
  { name: 'Servicios', icon: '◎', nature: 'fixed', essential: true, subs: ['Luz', 'Agua', 'Gas', 'Internet y telefonía'] },
  { name: 'Supermercado', icon: '◧', nature: 'variable', essential: true },
  { name: 'Restaurantes', icon: '◐', nature: 'variable', subs: ['Café', 'Comida', 'Entrega a domicilio'] },
  { name: 'Transporte', icon: '◇', nature: 'variable', essential: true, subs: ['Gasolina', 'Apps de transporte', 'Estacionamiento', 'Mantenimiento auto'] },
  { name: 'Salud', icon: '✚', nature: 'variable', essential: true, subs: ['Consultas', 'Farmacia', 'Seguro de gastos médicos'] },
  { name: 'Suscripciones', icon: '↻', nature: 'fixed' },
  { name: 'Deporte y bienestar', icon: '△', nature: 'fixed' },
  { name: 'Compras', icon: '◫', nature: 'variable', subs: ['Ropa', 'Tecnología', 'Hogar'] },
  { name: 'Ocio y viajes', icon: '✈', nature: 'variable' },
  { name: 'Educación', icon: '▤', nature: 'fixed' },
  { name: 'Regalos y donativos', icon: '❖', nature: 'variable' },
  { name: 'Impuestos y trámites', icon: '§', nature: 'variable' },
  { name: 'Seguros', icon: '◈', nature: 'fixed', essential: true },
];

const INCOMES: CatDef[] = [
  { name: 'Sueldo', icon: '◆' },
  { name: 'Bonos y aguinaldo', icon: '✦' },
  { name: 'Honorarios', icon: '◇' },
  { name: 'Reembolsos', icon: '↺' },
  { name: 'Otros ingresos', icon: '+' },
];

/** Categorías iniciales razonables para México. El usuario puede editarlas. */
export function defaultCategories(): Account[] {
  const out: Account[] = [];
  let sort = 0;
  for (const c of EXPENSES) {
    const parent = makeAccount({ name: c.name, kind: 'expense', icon: c.icon, sort: sort++, ...(c.nature ? { nature: c.nature } : {}), ...(c.essential ? { essential: true } : {}) });
    out.push(parent);
    for (const s of c.subs ?? []) {
      out.push(makeAccount({ name: s, kind: 'expense', parentId: parent.id, sort: sort++, ...(c.nature ? { nature: c.nature } : {}), ...(c.essential ? { essential: true } : {}) }));
    }
  }
  for (const c of INCOMES) out.push(makeAccount({ name: c.name, kind: 'income', icon: c.icon, sort: sort++ }));
  return out;
}

export function initialAccounts(): Account[] {
  return ensureSystemAccounts(defaultCategories());
}

export const PAYMENT_METHODS = ['Tarjeta de débito', 'Tarjeta de crédito', 'Efectivo', 'Transferencia SPEI', 'Domiciliación', 'CoDi / QR'];
