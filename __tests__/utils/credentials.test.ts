import { anySet, collectCredentials, fieldStatus, isPersonal, isShown, missingOn, needsSetup } from '../../src/utils/credentials';

const secret = (key: string, over: Record<string, unknown> = {}) => ({
  key, scope: 'integration', description: '', value_type: 'str', required: true, is_sensitive: true, is_set: true, ...over,
});

const snap = (commands: any[], extra: Record<string, unknown> = {}) =>
  ({ schema_version: 1, commands_schema_version: 1, commands, agents: [], device_families: [], ...extra }) as any;

describe('collectCredentials', () => {
  const kitchen = snap([
    { command_name: 'read_email', associated_service: 'Gmail', description: '', secrets: [secret('GMAIL_CLIENT_ID'), secret('GMAIL_ACCOUNT', { scope: 'user', is_sensitive: false, value: 'me@x' })] },
    { command_name: 'calculate', description: '', secrets: [] },
  ]);
  const office = snap(
    [{ command_name: 'send_email', associated_service: 'Gmail', description: '', secrets: [secret('GMAIL_CLIENT_ID', { is_set: false })] }],
    { device_families: [{ family_name: 'nest', friendly_name: 'Nest', description: '', connection_type: 'cloud', supported_domains: [], secrets: [secret('NEST_PROJECT_ID')], is_configured: true }] },
  );
  const creds = collectCredentials([{ nodeId: 'k', snapshot: kitchen }, { nodeId: 'o', snapshot: office }]);

  it('merges a service across nodes and skips packages with nothing to set', () => {
    expect(creds.map((c) => c.id)).toEqual(['service:Gmail', 'device:nest']);
    const gmail = creds[0];
    expect(gmail.nodes.map((n) => n.nodeId)).toEqual(['k', 'o']);
    expect(gmail.fields.map((f) => f.key)).toEqual(['GMAIL_CLIENT_ID', 'GMAIL_ACCOUNT']);
  });

  it('keeps only non-sensitive values', () => {
    const k = creds[0].nodes[0];
    expect(k.values).toEqual({ GMAIL_ACCOUNT: 'me@x' });
  });

  it('knows what needs setup, per node and per field, and what is personal', () => {
    const gmail = creds[0];
    expect(needsSetup(gmail)).toBe(true);
    expect(missingOn(gmail, gmail.nodes[1]).map((f) => f.key)).toEqual(['GMAIL_CLIENT_ID']);
    expect(missingOn(gmail, gmail.nodes[0])).toEqual([]);
    expect(isPersonal(gmail)).toBe(true);
    const clientId = gmail.fields[0];
    expect(fieldStatus(gmail, clientId, ['k', 'o'])).toBe('partly');
    expect(fieldStatus(gmail, clientId, ['k'])).toBe('set');
    expect(fieldStatus(gmail, clientId, ['o'])).toBe('required');
    expect(needsSetup(creds[1])).toBe(false);
  });

  it('names a bare command for people and knows when nothing is set', () => {
    const only = collectCredentials([{
      nodeId: 'k',
      snapshot: snap([{ command_name: 'export_shopping_list', description: '', secrets: [secret('STORE', { required: false, is_set: false })] }]),
    }]);
    expect(only[0].name).toBe('Export shopping list');
    expect(anySet(only[0])).toBe(false);
    expect(anySet(creds[0])).toBe(true);
  });
});

describe('isShown (the SDK show_when condition)', () => {
  const f = (show_when?: unknown) => ({ key: 'IMAP_HOST', show_when } as any);
  const v = (values: Record<string, string>) => (k: string) => values[k];

  it('shows a field with no condition', () => {
    expect(isShown(f(), v({}))).toBe(true);
  });
  it('shows a field whose condition is met and hides one whose condition is not', () => {
    const imap = f({ EMAIL_PROVIDER: ['imap', 'yahoo'] });
    expect(isShown(imap, v({ EMAIL_PROVIDER: 'imap' }))).toBe(true);
    expect(isShown(imap, v({ EMAIL_PROVIDER: 'gmail' }))).toBe(false);
  });
  it('hides a field whose controller is not set, as the SDK does', () => {
    expect(isShown(f({ EMAIL_PROVIDER: ['imap'] }), v({}))).toBe(false);
  });
  it('needs every key to match', () => {
    const both = f({ A: ['1'], B: ['2'] });
    expect(isShown(both, v({ A: '1', B: '2' }))).toBe(true);
    expect(isShown(both, v({ A: '1', B: '3' }))).toBe(false);
  });
  it('shows the field when the condition is malformed or unknown', () => {
    for (const bad of [{}, 'imap', ['imap'], null, { EMAIL_PROVIDER: 'imap' }, { EMAIL_PROVIDER: [1] }]) {
      expect(isShown(f(bad), v({ EMAIL_PROVIDER: 'gmail' }))).toBe(true);
    }
  });
  it('does not count a hidden required field as missing', () => {
    const [cred] = collectCredentials([{ nodeId: 'k', snapshot: snap([{ command_name: 'read_email', associated_service: 'Email', description: '', secrets: [
      secret('EMAIL_PROVIDER', { is_sensitive: false, value: 'gmail' }),
      secret('IMAP_HOST', { is_set: false, show_when: { EMAIL_PROVIDER: ['imap'] } }),
    ] }]) }]);
    expect(missingOn(cred, cred.nodes[0])).toEqual([]);
    cred.nodes[0].values.EMAIL_PROVIDER = 'imap';
    expect(missingOn(cred, cred.nodes[0]).map((x) => x.key)).toEqual(['IMAP_HOST']);
  });
});
