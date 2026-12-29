import { checklist, type ChecklistStep } from '../../src/utils/checklist';

// What jarvisd's GET …/setup-checklist answers (jarvis-server internal/modules/cc/setup_checklist.go).
const steps = (over: Partial<Record<ChecklistStep['id'], Partial<ChecklistStep>>> = {}) => {
  const items: ChecklistStep[] = (['phone', 'family', 'inbox', 'speaker', 'computer', 'voice'] as const).map((id) => ({
    id,
    state: id === 'voice' ? 'locked' : 'todo',
    ...(id === 'family' ? { count: 1 } : {}),
    ...over[id],
  }));
  return { items, done: items.filter((i) => i.state === 'done').length, total: items.length };
};
const item = (r: ReturnType<typeof checklist>, id: string) => r.items.find((i) => i.id === id)!;

describe('checklist (phone)', () => {
  it("lists jarvisd's steps in its order, voice last", () => {
    const r = checklist(steps(), 'Maple Street');
    expect(r.items.map((i) => i.id)).toEqual(['phone', 'family', 'inbox', 'speaker', 'computer', 'voice']);
    expect(r.total).toBe(6);
  });

  it('a locked voice item has its locked line and no button', () => {
    const v = item(checklist(steps(), 'Maple Street'), 'voice');
    expect(v).toMatchObject({
      name: 'Teach Jarvis everyone’s voice',
      line2: 'Opens once a speaker or this computer can hear the room, so Jarvis knows who’s asking.',
      done: false,
      locked: true,
    });
    expect(v.cta).toBeUndefined();
  });

  it('an open voice item has Open', () => {
    expect(item(checklist(steps({ voice: { state: 'todo' } }), 'M'), 'voice')).toMatchObject({
      line2: 'Each person says a few sentences on a speaker or computer, so Jarvis knows who’s asking.',
      cta: 'Open',
      locked: false,
    });
  });

  it('the phone is done on the phone, whatever jarvisd says; the rest follow its states', () => {
    const r = checklist(steps(), 'Maple Street');
    expect(r.done).toBe(1);
    expect(item(r, 'phone')).toMatchObject({ name: 'Joined Maple Street', done: true });
    expect(item(r, 'phone').cta).toBeUndefined();
    expect(item(r, 'family')).toMatchObject({ done: false, cta: 'Invite' });
    expect(item(r, 'inbox')).toMatchObject({ done: false, cta: 'Connect' });
  });

  it('done steps say what is done, with the member count', () => {
    const r = checklist(
      steps({ family: { state: 'done', count: 3 }, inbox: { state: 'done' }, speaker: { state: 'done' }, computer: { state: 'done' } }),
      'M',
    );
    expect(r.done).toBe(5);
    expect(item(r, 'family').line2).toBe('3 people in your home');
    expect(item(r, 'inbox').line2).toBe('Your inbox and calendar are connected');
    expect(item(r, 'speaker').line2).toBe('A speaker is set up');
    expect(item(r, 'computer')).toMatchObject({ line2: 'Jarvis is on a computer in your home', done: true });
    expect(item(r, 'computer').cta).toBeUndefined();
  });

  it('a computer that registered but is not online yet waits, with no button', () => {
    const c = item(checklist(steps({ computer: { state: 'waiting', name: 'Study PC' } }), 'M'), 'computer');
    expect(c).toMatchObject({ line2: 'Waiting for Study PC to come online', done: false, locked: false });
    expect(c.cta).toBeUndefined();
  });

  it('leaves out a step this build has no words for', () => {
    const s = steps();
    s.items.push({ id: 'garden' as ChecklistStep['id'], state: 'todo' });
    expect(checklist(s, 'M').items.map((i) => i.id)).not.toContain('garden');
  });
});
