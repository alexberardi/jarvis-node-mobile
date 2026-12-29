/**
 * Get more out of Jarvis (SIMPLE-SETUP S4) on the phone: the member home's checklist. jarvisd
 * keeps each step's state (GET …/setup-checklist, jarvis-server docs/SETUP-PARITY.md build item
 * 5) so the phone and the web agree; this file only words it, as the web's
 * components/setup/checklist.ts does. Pure, so the card and its tests share it.
 *
 * On the phone the phone item is always done: you are reading this on it (jarvisd ticks it once
 * this phone took push notifications, which says nothing more here).
 */

export type ChecklistId = 'phone' | 'family' | 'inbox' | 'speaker' | 'computer' | 'voice';

/** One step as jarvisd sends it. family carries the member count; a waiting computer its name. */
export interface ChecklistStep {
  id: ChecklistId;
  state: 'done' | 'todo' | 'locked' | 'waiting';
  count?: number;
  name?: string;
}

export interface ChecklistState {
  items: ChecklistStep[];
  done: number;
  total: number;
}

export interface ChecklistItem {
  id: ChecklistId;
  name: string;
  line2: string;
  done: boolean;
  /** Not open yet: shown dimmed, with no button. */
  locked: boolean;
  /** The button; none when the item is done, locked or waiting. */
  cta?: string;
}

interface Words {
  name: string;
  line2: string;
  cta?: string;
  doneLine: (s: ChecklistStep) => string;
  lockedLine?: string;
}

const words = (householdName: string): Record<ChecklistId, Words> => ({
  phone: { name: `Joined ${householdName}`, line2: 'You’re signed in on this phone', doneLine: () => 'You’re signed in on this phone' },
  family: {
    name: 'Invite your family',
    line2: 'Each person gets their own reminders, calendar and voice. 1 minute.',
    cta: 'Invite',
    doneLine: (s) => `${s.count} people in your home`,
  },
  inbox: {
    name: 'Connect your inbox and calendar',
    line2: 'Sign in with Google, Apple or Microsoft. 2 minutes.',
    cta: 'Connect',
    doneLine: () => 'Your inbox and calendar are connected',
  },
  speaker: {
    name: 'Talk to Jarvis from any room',
    line2: 'Set up a Jarvis speaker, or use an old phone or tablet. 5 minutes.',
    cta: 'Set up',
    doneLine: () => 'A speaker is set up',
  },
  computer: {
    name: 'Let Jarvis help on a computer',
    line2: 'Open apps, fill in forms and browse for you. 3 minutes.',
    cta: 'Install',
    doneLine: () => 'Jarvis is on a computer in your home',
  },
  voice: {
    name: 'Teach Jarvis everyone’s voice',
    line2: 'Each person says a few sentences on a speaker or computer, so Jarvis knows who’s asking.',
    cta: 'Open',
    doneLine: () => 'Jarvis knows everyone’s voice',
    lockedLine: 'Opens once a speaker or this computer can hear the room, so Jarvis knows who’s asking.',
  },
});

export function checklist(s: ChecklistState, householdName: string): { items: ChecklistItem[]; done: number; total: number } {
  const w = words(householdName);
  const items = s.items
    .filter((st) => st.id in w) // a step this build has no words for yet
    .map((st): ChecklistItem => {
      const it = w[st.id];
      const base = { id: st.id, name: it.name, done: false, locked: false };
      if (st.id === 'phone' || st.state === 'done') return { ...base, line2: it.doneLine(st), done: true };
      if (st.state === 'locked') return { ...base, line2: it.lockedLine ?? it.line2, locked: true };
      if (st.state === 'waiting') return { ...base, line2: `Waiting for ${st.name} to come online` };
      return { ...base, line2: it.line2, cta: it.cta };
    });
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}
