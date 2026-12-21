// Loading an existing tag for editing. Only the NFC link works: the QR link holds only part of the data.

import { todayIso } from '../core/bytes';
import { parseCode } from '../core/crypto';
import { ITEM_KEYS, defaultVisibility, type ItemKey, type Profile } from '../core/model';
import { fragmentOf, openSecret, parseLinkFragment } from '../core/record';

export class EditLoadError extends Error {
  constructor(
    public readonly reason: 'qr-link' | 'damaged' | 'no-settings',
    message: string,
  ) {
    super(message);
    this.name = 'EditLoadError';
  }
}

const QR_MESSAGE =
  'Das ist der Link aus dem QR-Code. Er enthält nur einen Teil der Angaben und reicht zum Bearbeiten nicht. Bitte den NFC-Link vom Chip oder vom Sicherungsblatt verwenden.';

/**
 * Reads a pasted NFC link and the code and returns the complete profile.
 * Throws EditLoadError, CodeFormatError (bad code format) or WrongCodeError (code does not match).
 */
export async function loadForEditing(linkText: string, codeInput: string): Promise<{ profile: Profile; code: string }> {
  const frag = fragmentOf(linkText);
  if (/^#?[Qq]/.test(frag)) throw new EditLoadError('qr-link', QR_MESSAGE);
  let rec;
  try {
    rec = parseLinkFragment(frag);
  } catch {
    rec = null;
  }
  if (!rec) throw new EditLoadError('damaged', 'Der Link ist unvollständig oder beschädigt. Bitte den ganzen NFC-Link einfügen.');
  if (rec.kind !== 'nfc') throw new EditLoadError('qr-link', QR_MESSAGE);
  const code = parseCode(codeInput);
  const secret = await openSecret(rec, code);
  if (!secret.settings) throw new EditLoadError('no-settings', 'Dieser Link enthält nicht alle Angaben zum Bearbeiten.');
  const visibility = defaultVisibility();
  for (const k of ITEM_KEYS) if (rec.open[k] !== undefined) visibility[k] = 'open';
  const qr = Object.fromEntries(ITEM_KEYS.map((k) => [k, secret.settings!.qr.includes(k)])) as Record<ItemKey, boolean>;
  return {
    profile: { values: { ...rec.open, ...secret.items }, visibility, qr, print: secret.settings.print, stand: todayIso() },
    code,
  };
}
