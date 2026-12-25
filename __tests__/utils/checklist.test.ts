import { checklist } from '../../src/utils/checklist';

const facts = { householdName: 'Maple Street', nodeKinds: [] as (string | null)[], members: 1 };
const item = (r: ReturnType<typeof checklist>, id: string) => r.items.find((i) => i.id === id)!;

describe('checklist (phone)', () => {
  it('lists the web card’s items in its order, voice last', () => {
    const r = checklist(facts);
    expect(r.items.map((i) => i.id)).toEqual(['phone', 'family', 'inbox', 'speaker', 'computer', 'voice']);
    expect(r.total).toBe(6);
  });

  it('the voice item is locked, with no button, until a speaker or computer exists', () => {
    const v = item(checklist(facts), 'voice');
    expect(v).toMatchObject({
      name: 'Teach Jarvis everyone’s voice',
      line2: 'Opens once a speaker or this computer can hear the room, so Jarvis knows who’s asking.',
      done: false,
      locked: true,
    });
    expect(v.cta).toBeUndefined();
  });

  it.each([[null], ['desktop']])('the voice item opens once there is a node (%s)', (kind) => {
    const v = item(checklist({ ...facts, nodeKinds: [kind] }), 'voice');
    expect(v).toMatchObject({
      line2: 'Each person says a few sentences on a speaker or computer, so Jarvis knows who’s asking.',
      cta: 'Open',
      done: false,
      locked: false,
    });
  });

  it('with nothing set up, only the phone is done', () => {
    const r = checklist(facts);
    expect(r.done).toBe(1);
    expect(item(r, 'phone')).toMatchObject({ name: 'Joined Maple Street', done: true });
    expect(item(r, 'phone').cta).toBeUndefined();
    expect(item(r, 'family')).toMatchObject({ done: false, cta: 'Invite' });
    expect(item(r, 'inbox')).toMatchObject({ done: false, cta: 'Connect' });
  });

  it('a computer ticks the computer, not the speaker', () => {
    const r = checklist({ ...facts, nodeKinds: ['desktop'] });
    expect(item(r, 'computer')).toMatchObject({ done: true, line2: 'Jarvis is on a computer in your home' });
    expect(item(r, 'computer').cta).toBeUndefined();
    expect(item(r, 'speaker').done).toBe(false);
  });

  it('a speaker ticks the speaker', () => {
    const r = checklist({ ...facts, nodeKinds: [null] });
    expect(item(r, 'speaker')).toMatchObject({ done: true, line2: 'A speaker is set up' });
    expect(item(r, 'computer').done).toBe(false);
  });

  it('two people tick the family', () => {
    const r = checklist({ ...facts, members: 2 });
    expect(item(r, 'family')).toMatchObject({ done: true, line2: '2 people in your home' });
    expect(r.done).toBe(2);
  });

  it('the inbox never ticks yet', () => {
    const r = checklist({ ...facts, nodeKinds: [null, 'desktop'], members: 3 });
    expect(r.done).toBe(4);
    expect(item(r, 'inbox').done).toBe(false);
  });
});
