/**
 * Get more out of Jarvis (SIMPLE-SETUP S4) on the phone: the member home's checklist. Mirrors
 * jarvis-server's web/admin/src/components/setup/checklist.ts (same ids, wording and done
 * rules) so the two cards agree. Pure, so the card and its tests share it.
 *
 * On the phone the phone item is always done: you are reading this on it. The inbox has no
 * signal yet (none on the web either), so it never ticks. The voice item is left out until
 * simple setup step 6 brings voice enrollment to the phone.
 */

export type ChecklistId = 'phone' | 'family' | 'inbox' | 'speaker' | 'computer';

export interface ChecklistItem {
  id: ChecklistId;
  name: string;
  line2: string;
  done: boolean;
  /** The button; none when the item is done. */
  cta?: string;
}

export interface ChecklistFacts {
  /** The household's name, for the phone item. */
  householdName: string;
  /** node_kind of every node in the household: "desktop" for the agent, null for a speaker. */
  nodeKinds: (string | null | undefined)[];
  /** How many people are in the household. */
  members: number;
}

type Def = Omit<ChecklistItem, 'done'> & { done?: boolean; doneLine?: string };

export function checklist({ householdName, nodeKinds, members }: ChecklistFacts): {
  items: ChecklistItem[];
  done: number;
  total: number;
} {
  const speaker = nodeKinds.some((k) => k !== 'desktop');
  const computer = nodeKinds.includes('desktop');
  const defs: Def[] = [
    {
      id: 'phone',
      name: `Joined ${householdName}`,
      line2: 'You’re signed in on this phone',
      done: true,
    },
    {
      id: 'family',
      name: 'Invite your family',
      line2: 'Each person gets their own reminders, calendar and voice. 1 minute.',
      cta: 'Invite',
      done: members > 1,
      doneLine: `${members} people in your home`,
    },
    {
      id: 'inbox',
      name: 'Connect your inbox and calendar',
      line2: 'Sign in with Google, Apple or Microsoft. 2 minutes.',
      cta: 'Connect',
    },
    {
      id: 'speaker',
      name: 'Talk to Jarvis from any room',
      line2: 'Set up a Jarvis speaker, or use an old phone or tablet. 5 minutes.',
      cta: 'Set up',
      done: speaker,
      doneLine: 'A speaker is set up',
    },
    {
      id: 'computer',
      name: 'Let Jarvis help on a computer',
      line2: 'Open apps, fill in forms and browse for you. 3 minutes.',
      cta: 'Install',
      done: computer,
      doneLine: 'Jarvis is on a computer in your home',
    },
  ];
  const items = defs.map(({ doneLine, done = false, ...d }): ChecklistItem =>
    done ? { id: d.id, name: d.name, line2: doneLine ?? d.line2, done } : { ...d, done },
  );
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}
