/**
 * Display helpers for the phonebook (businesses Jarvis can call).
 *
 * Formatting is presentation-only — the stored value is always what the
 * server accepted (E.164), and that's what gets dialed.
 */
import type { PhoneContact, PhoneContactSource } from '../api/phoneContactsApi';

/**
 * '+15551234567' → '(555) 123-4567'.
 *
 * Only US/NANP numbers get prettified; anything else is returned untouched
 * rather than mangled into a shape it doesn't have.
 */
export const formatPhoneNumber = (raw: string): string => {
  const value = (raw ?? '').trim();
  if (!value) return '';
  const digits = value.replace(/\D/g, '');
  const national =
    digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (national.length !== 10) return value;
  return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
};

/** Short badge text explaining how a contact got into the phonebook. */
export const sourceLabel = (source: PhoneContactSource | string): string => {
  switch (source) {
    case 'call':
      return 'saved from a call';
    case 'web':
      return 'found by search';
    case 'manual':
      return 'added by you';
    default:
      return String(source || 'saved');
  }
};

/** Icon for the source badge, matching the repo's MaterialCommunityIcons set. */
export const sourceIcon = (source: PhoneContactSource | string): string => {
  switch (source) {
    case 'call':
      return 'phone-check';
    case 'web':
      return 'magnify';
    default:
      return 'account-edit';
  }
};

/** Case-insensitive name sort, so the list order is stable and predictable. */
export const sortContacts = (contacts: PhoneContact[]): PhoneContact[] =>
  [...contacts].sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' }),
  );

/**
 * Client-side check for the required fields.
 *
 * Deliberately shallow: the server owns real number validation (E.164
 * normalization, emergency/short-code/premium denial), and duplicating those
 * rules here would guarantee drift. This only catches empty submissions.
 */
export const validateContactDraft = (draft: {
  name: string;
  number: string;
}): { name?: string; number?: string } => {
  const errors: { name?: string; number?: string } = {};
  if (!draft.name.trim()) errors.name = 'Name is required';
  if (!draft.number.trim()) errors.number = 'Phone number is required';
  return errors;
};

/**
 * Digits to compare two numbers by, whatever their formatting: '+1 (555)
 * 123-4567', '555.123.4567' and the server's '+15551234567' all match. A NANP
 * number's leading country code is dropped, as the address book often omits it.
 */
const numberKey = (raw: string): string => {
  const digits = (raw ?? '').replace(/\D/g, '');
  return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
};

/** True when two numbers dial the same line. */
export const sameNumber = (a: string, b: string): boolean => {
  const key = numberKey(a);
  return key.length > 0 && key === numberKey(b);
};

/** One number from the phone's address book, as a row of the import list. */
export interface AddressBookRow {
  key: string;
  name: string;
  number: string;
  /** The number's own label in the address book ('mobile', 'home'), if any. */
  label: string | null;
}

/** The fields of an address-book contact the import list reads. */
export interface AddressBookContact {
  id?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  phoneNumbers?: { number?: string; digits?: string; label?: string }[];
}

/**
 * One row per number, so a contact with a mobile and a home number can be
 * picked by either. Contacts with no number, or no name to save them under,
 * are left out.
 */
export const addressBookRows = (contacts: AddressBookContact[]): AddressBookRow[] => {
  const rows: AddressBookRow[] = [];
  contacts.forEach((contact, ci) => {
    const name = (
      contact.name ||
      [contact.firstName, contact.lastName].filter(Boolean).join(' ')
    ).trim();
    if (!name) return;
    (contact.phoneNumbers ?? []).forEach((phone, pi) => {
      const number = (phone.number || phone.digits || '').trim();
      if (!number) return;
      rows.push({
        key: `${contact.id ?? ci}:${pi}`,
        name,
        number,
        label: phone.label?.trim() || null,
      });
    });
  });
  return rows;
};

/**
 * The name each picked row is saved under. Names must be unique in the
 * phonebook, so when two numbers of the same person are picked each gets its
 * label: 'Grandma (mobile)', 'Grandma (home)'.
 */
export const importNames = (rows: AddressBookRow[]): string[] => {
  const counts = new Map<string, number>();
  rows.forEach((r) => counts.set(r.name, (counts.get(r.name) ?? 0) + 1));
  return rows.map((r) =>
    (counts.get(r.name) ?? 0) > 1 && r.label ? `${r.name} (${r.label})` : r.name,
  );
};
