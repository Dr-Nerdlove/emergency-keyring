// Shared test data. Only invented people; phone numbers from the range reserved for media productions.
import { defaultQr, defaultVisibility, emptyPrint, type ItemKey, type Items, type Profile } from '../src/core/model';

export const CODE = 'K7Q2M9XV4HRT';

export function sampleItems(): Items {
  return {
    name: 'Jürgen Größe-Übermaß (erfunden)',
    birthDate: '1951-07-30',
    allergies: 'Penicillin, Nüsse – Atemnot',
    medications: 'Ramipril 5 mg 1-0-0\nMetformin 500 mg 1-0-1',
    diagnoses: 'Herzschwäche, Diabetes Typ 2',
    contact1: { name: 'Anna Beispiel', relation: 'Tochter', phone: '+49 30 23125 111' },
    contact2: { name: 'Bodo Muster', relation: 'Nachbar', phone: '030 23125 112' },
    gp: { name: 'Praxis Dr. Testfall', phone: '030 23125 113' },
    directive: { exists: true, date: '2023-11-05', location: 'Ordner im Schreibtisch' },
    trusted: { name: 'Anna Beispiel', phone: '030 23125 111' },
    cloudLink: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing',
    note: 'Ich höre schlecht – bitte laut sprechen. Ünïcödé ✓',
  };
}

export function sampleProfile(open: ItemKey[] = ['name', 'allergies', 'medications', 'contact1', 'contact2']): Profile {
  const visibility = defaultVisibility();
  for (const k of open) visibility[k] = 'open';
  return {
    values: sampleItems(),
    visibility,
    qr: defaultQr(),
    print: { ...emptyPrint(), keywords: ['PENICILLIN-ALLERGIE'], printDirective: true },
    stand: '2026-12-01',
  };
}
