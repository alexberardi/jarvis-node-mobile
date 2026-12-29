import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Alert, RefreshControl, ScrollView, Share, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Chip,
  Dialog,
  HelperText,
  IconButton,
  List,
  Portal,
  SegmentedButtons,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import {
  createInvite,
  leaveHousehold,
  listHouseholdMembers,
  listInvites,
  removeMember,
  revokeInvite,
  updateMember,
  type HouseholdMember,
  type InviteCode,
  type MemberUpdate,
} from '../../api/householdApi';
import { useAuth } from '../../auth/AuthContext';
import EditableDateTimeField from '../../components/EditableDateTimeField';
import { displayNameOf } from '../../utils/displayName';
import { parseServerDate } from '../../utils/serverTime';
import { formatDateToIso, parseIsoToDate } from '../../utils/time';

const detailOf = (err: unknown, fallback: string): string => {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  // A 422 carries a list of field errors.
  if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') return detail[0].msg;
  return fallback;
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  power_user: 'Power User',
  member: 'Member',
  child: 'Child',
  guest: 'Guest',
};

/** Exact permissions, for the Advanced fold (docs/decisions/2026-12-24-child-guest-roles.md in jarvis-server). */
const ROLE_PERMISSIONS: [string, string][] = [
  ['admin', 'Everything, including who is in the household and their roles.'],
  ['power_user', 'Household settings, devices and invites; cannot change roles or remove people.'],
  ['member', 'Uses Jarvis and the app; cannot change household settings.'],
  ['child', 'Their own profile and voice; no household settings, no purchase approvals, answers kept suitable.'],
  ['guest', 'Voice only, at a speaker, until the end date: only the things picked for them. Cannot sign in to the app.'],
];

// shortcut: the server has no endpoint listing guest scope tags; this copies the user-facing ones from
// jarvis-server internal/modules/cc/policy/scope.go (the web PeoplePage's list). Fetch them once the server lists them.
export const GUEST_SCOPES: { tag: string; label: string }[] = [
  { tag: 'lights', label: 'Lights' },
  { tag: 'music', label: 'Music' },
  { tag: 'climate', label: 'Heating and cooling' },
  { tag: 'locks', label: 'Locks' },
  { tag: 'covers', label: 'Blinds and shades' },
  { tag: 'timers', label: 'Timers' },
  { tag: 'weather', label: 'Weather' },
  { tag: 'time', label: 'Time' },
  { tag: 'fun', label: 'Fun' },
  { tag: 'calculator', label: 'Calculator' },
  { tag: 'sports', label: 'Sports' },
];

/** Roles an invite can give: never Guest, which needs an end date (the server refuses it). */
const INVITE_ROLES = ['member', 'power_user', 'admin', 'child'];
const INVITE_FOR: Record<string, string> = {
  member: 'a family member',
  power_user: 'a power user',
  admin: 'an admin',
  child: 'a child',
};

const andList = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

const shortDay = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** The plain-language line under a person's name. */
export const describeMember = (m: HouseholdMember): string => {
  switch (m.role) {
    case 'admin':
    case 'power_user':
      return 'Can change everything';
    case 'child':
      return "Child · can't buy things or change settings";
    case 'guest': {
      const end = parseServerDate(m.expires_at);
      const until = !end ? 'Guest' : end.getTime() <= Date.now() ? 'Guest · ended' : `Guest until ${shortDay(end)}`;
      const scopes = (m.scopes ?? []).map((t) => GUEST_SCOPES.find((s) => s.tag === t)?.label.toLowerCase() ?? t);
      return scopes.length ? `${until} · can use ${andList(scopes)}` : `${until} · can't use anything yet`;
    }
    default:
      return ROLE_LABELS[m.role] ?? m.role;
  }
};

const inviteSummary = (inv: InviteCode) => {
  const uses = inv.max_uses === 1 ? 'works once' : inv.max_uses ? `works ${inv.max_uses} times` : 'works any number of times';
  const end = parseServerDate(inv.expires_at);
  const days = end ? Math.max(1, Math.round((end.getTime() - Date.now()) / 86400000)) : null;
  const expires = days === null ? '' : days === 1 ? ' and expires in a day' : ` and expires in ${days} days`;
  return `Whoever uses this code joins as ${INVITE_FOR[inv.default_role] ?? inv.default_role}. The code ${uses}${expires}.`;
};

const weekFromNow = () => {
  const d = new Date(Date.now() + 7 * 86400000);
  d.setSeconds(0, 0);
  return formatDateToIso(d);
};

/**
 * PeopleScreen is the household's people: who is in it and what each can do, inviting someone,
 * and (for an admin) changing a role, including Child and Guest with a guest's end date and scopes.
 */
const PeopleScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const { state, fetchHouseholds } = useAuth();
  const hh = state.activeHouseholdId ?? '';
  const token = state.accessToken ?? '';
  const qc = useQueryClient();

  const membersQ = useQuery({
    queryKey: ['people', hh],
    queryFn: () => listHouseholdMembers(hh, token),
    enabled: !!hh,
  });
  const members = membersQ.data ?? [];
  const me = members.find((m) => m.user_id === state.user?.id);
  const isAdmin = me?.role === 'admin';
  const canInvite = isAdmin || me?.role === 'power_user';
  const invitesQ = useQuery({
    queryKey: ['invites', hh],
    queryFn: () => listInvites(hh, token),
    enabled: !!hh && canInvite,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['people', hh] });
    qc.invalidateQueries({ queryKey: ['invites', hh] });
  };

  // Editing a member
  const [editing, setEditing] = useState<HouseholdMember | null>(null);
  const [role, setRole] = useState('member');
  const [guestEnd, setGuestEnd] = useState('');
  const [scopes, setScopes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const openEdit = (m: HouseholdMember) => {
    const end = parseServerDate(m.expires_at);
    setEditing(m);
    setRole(m.role);
    setGuestEnd(end ? formatDateToIso(end) : weekFromNow());
    setScopes(m.role === 'guest' ? m.scopes ?? [] : ['lights', 'music']);
    setEditError(null);
  };
  const guestEndOk = parseIsoToDate(guestEnd).getTime() > Date.now();

  const save = async () => {
    if (!editing) return;
    // A non-guest must not carry expires_at or scopes: the server refuses them (422).
    const body: MemberUpdate =
      role === 'guest' ? { role, expires_at: parseIsoToDate(guestEnd).toISOString(), scopes } : { role };
    setSaving(true);
    setEditError(null);
    try {
      await updateMember(hh, editing.user_id, body, token);
      setEditing(null);
      refresh();
    } catch (err) {
      setEditError(detailOf(err, 'Could not save the change'));
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = (m: HouseholdMember) => {
    Alert.alert('Remove from household', `Remove ${displayNameOf(m)} from this household?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeMember(hh, m.user_id, token);
            setEditing(null);
            refresh();
          } catch (err) {
            Alert.alert('Error', detailOf(err, 'Could not remove them'));
          }
        },
      },
    ]);
  };

  // Inviting
  const [inviting, setInviting] = useState(false);
  const [inviteRole, setInviteRole] = useState('member');
  const [inviteDays, setInviteDays] = useState('1');
  const [inviteUses, setInviteUses] = useState('1');
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState<InviteCode | null>(null);

  const makeInvite = async () => {
    setCreating(true);
    try {
      const uses = parseInt(inviteUses, 10);
      const inv = await createInvite(
        hh,
        { default_role: inviteRole, expires_in_days: parseInt(inviteDays, 10) || 1, ...(uses > 0 ? { max_uses: uses } : {}) },
        token,
      );
      setFresh(inv);
      setInviting(false);
      refresh();
    } catch (err) {
      Alert.alert('Error', detailOf(err, 'Could not make the invite'));
    } finally {
      setCreating(false);
    }
  };

  const confirmRevoke = (inv: InviteCode) => {
    Alert.alert('Revoke invite', `Revoke code ${inv.code}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: async () => {
          try {
            await revokeInvite(hh, inv.id, token);
            if (fresh?.id === inv.id) setFresh(null);
            refresh();
          } catch {
            Alert.alert('Error', 'Could not revoke the invite');
          }
        },
      },
    ]);
  };

  // Leaving
  const [leaving, setLeaving] = useState(false);
  const canLeave = (state.households?.length ?? 0) > 1;
  const confirmLeave = () => {
    const last = members.length === 1;
    Alert.alert(
      'Leave household',
      last
        ? 'You are the only member. This household and all its nodes will be deleted.'
        : "You will lose access to this household's nodes and settings.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            setLeaving(true);
            try {
              await leaveHousehold(hh, token);
              fetchHouseholds();
              navigation.goBack();
            } catch (err) {
              Alert.alert('Error', detailOf(err, 'Could not leave the household'));
            } finally {
              setLeaving(false);
            }
          },
        },
      ],
    );
  };

  const muted = { color: theme.colors.onSurfaceVariant };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="People" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={membersQ.isFetching} onRefresh={refresh} />}
      >
        {canInvite && (
          <Button testID="invite-create-open" mode="contained" icon="account-plus" style={styles.card} onPress={() => setInviting(true)}>
            Invite someone
          </Button>
        )}

        {fresh && (
          <Card style={styles.card} testID="invite-fresh">
            <Card.Content>
              <Text variant="titleMedium" style={styles.title}>Invite: send this code</Text>
              {!!fresh.url && (
                // White behind the code in both themes: phone cameras read dark on light (as the web's People page).
                <View style={styles.qr} testID="invite-qr" accessibilityLabel={`Invite code ${fresh.code} for the Jarvis app`}>
                  <QRCode value={fresh.url} size={160} backgroundColor="#ffffff" color="#000000" />
                </View>
              )}
              {!!fresh.url && <Text variant="bodySmall" style={muted}>Scan with the Jarvis app to join, or type the code.</Text>}
              <Text testID={`invite-code-${fresh.id}`} variant="headlineSmall" style={styles.code}>{fresh.code}</Text>
              <Text variant="bodySmall" style={muted}>{inviteSummary(fresh)}</Text>
              <View style={styles.actions}>
                <Button testID="invite-copy" icon="content-copy" onPress={() => Clipboard.setStringAsync(fresh.code)}>Copy code</Button>
                <Button
                  testID="invite-share"
                  icon="message-text-outline"
                  onPress={() => Share.share({ message: `Join our home on Jarvis: sign up in the app with the invite code ${fresh.code}` })}
                >
                  Text it
                </Button>
              </View>
              <Button testID="invite-change" onPress={() => { setInviteRole(fresh.default_role); setInviting(true); }}>
                Change who it's for
              </Button>
            </Card.Content>
          </Card>
        )}

        <Card style={styles.card}>
          <Card.Content>
            {membersQ.isLoading && <ActivityIndicator style={{ margin: 16 }} />}
            {membersQ.isError && (
              <View>
                <Text style={{ color: theme.colors.error, marginBottom: 8 }}>Could not load the household's people.</Text>
                <Button mode="outlined" compact onPress={() => membersQ.refetch()}>Retry</Button>
              </View>
            )}
            {members.map((m) => (
              // collapsable={false}: Android flattens a plain row, which breaks the e2e flows' childOf member-row-*.
              <View key={m.user_id} style={styles.row} testID={`member-row-${m.email}`} collapsable={false}>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyLarge">
                    {displayNameOf(m)}{m.user_id === me?.user_id ? ' (you)' : ''}
                  </Text>
                  <Text testID={`member-role-${m.user_id}`} variant="bodySmall" style={muted}>{describeMember(m)}</Text>
                </View>
                {isAdmin && m.user_id !== me?.user_id && (
                  <Button testID={`member-edit-${m.user_id}`} compact onPress={() => openEdit(m)}>Edit</Button>
                )}
              </View>
            ))}
          </Card.Content>
        </Card>

        <List.Accordion
          testID="people-advanced"
          title="Advanced"
          description="Roles and their exact permissions, invite codes"
          style={styles.fold}
        >
          <Card style={styles.card}>
            <Card.Content>
              <Text variant="titleSmall" style={styles.title}>Roles</Text>
              {ROLE_PERMISSIONS.map(([r, what]) => (
                <Text key={r} variant="bodySmall" style={{ marginBottom: 6 }}>
                  <Text variant="bodySmall" style={{ fontWeight: '600' }}>{ROLE_LABELS[r]} ({r}): </Text>
                  {what}
                </Text>
              ))}
            </Card.Content>
          </Card>
          {canInvite && (
            <Card style={styles.card}>
              <Card.Content>
                <Text variant="titleSmall" style={styles.title}>Invite codes</Text>
                {(invitesQ.data ?? []).length === 0 && <Text variant="bodySmall" style={muted}>No invite codes yet.</Text>}
                {(invitesQ.data ?? []).map((inv) => (
                  <View key={inv.id} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text testID={`invite-list-code-${inv.id}`} style={styles.mono}>{inv.code}</Text>
                      <Text variant="bodySmall" style={inv.revoked ? { color: theme.colors.error } : muted}>
                        {ROLE_LABELS[inv.default_role] ?? inv.default_role} ·{' '}
                        {inv.max_uses ? `${inv.use_count}/${inv.max_uses} used` : `${inv.use_count} used`} ·{' '}
                        {inv.revoked ? 'Revoked' : `expires ${shortDay(parseServerDate(inv.expires_at) ?? new Date(inv.expires_at))}`}
                      </Text>
                    </View>
                    {!inv.revoked && (
                      <IconButton testID={`invite-revoke-${inv.id}`} icon="close" size={18} onPress={() => confirmRevoke(inv)} />
                    )}
                  </View>
                ))}
              </Card.Content>
            </Card>
          )}
        </List.Accordion>

        {canLeave && (
          <Button
            testID="household-leave"
            mode="outlined"
            icon="logout"
            textColor={theme.colors.error}
            style={[styles.card, { borderColor: theme.colors.error }]}
            loading={leaving}
            onPress={confirmLeave}
          >
            Leave this household
          </Button>
        )}
      </ScrollView>

      <Portal>
        <Dialog visible={!!editing} onDismiss={() => setEditing(null)} testID="member-edit-dialog">
          <Dialog.Title>{editing ? displayNameOf(editing) : ''}</Dialog.Title>
          <Dialog.ScrollArea style={{ maxHeight: 460 }}>
            <ScrollView>
              <Text variant="labelMedium" style={styles.label}>Role</Text>
              <View style={styles.chips}>
                {Object.keys(ROLE_LABELS).map((r) => (
                  <Chip key={r} testID={`member-role-opt-${r}`} selected={role === r} showSelectedOverlay onPress={() => setRole(r)}>
                    {ROLE_LABELS[r]}
                  </Chip>
                ))}
              </View>
              {role === 'guest' && (
                <>
                  <Text variant="labelMedium" style={styles.label}>Guest until</Text>
                  <EditableDateTimeField testID="guest-end" value={guestEnd} onChange={setGuestEnd} />
                  {!guestEndOk && (
                    <HelperText testID="guest-end-error" type="error">Pick an end date in the future</HelperText>
                  )}
                  <Text variant="labelMedium" style={styles.label}>They can use</Text>
                  <View style={styles.chips}>
                    {GUEST_SCOPES.map((s) => (
                      <Chip
                        key={s.tag}
                        testID={`guest-scope-${s.tag}`}
                        selected={scopes.includes(s.tag)}
                        showSelectedOverlay
                        onPress={() => setScopes((cur) => (cur.includes(s.tag) ? cur.filter((t) => t !== s.tag) : [...cur, s.tag]))}
                      >
                        {s.label}
                      </Chip>
                    ))}
                  </View>
                </>
              )}
              {!!editError && <HelperText testID="member-edit-error" type="error">{editError}</HelperText>}
              {editing && (
                <Button testID="member-remove" textColor={theme.colors.error} icon="account-remove" style={{ marginVertical: 12 }} onPress={() => confirmRemove(editing)}>
                  Remove from household
                </Button>
              )}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setEditing(null)}>Cancel</Button>
            <Button testID="member-save" onPress={save} loading={saving} disabled={saving || (role === 'guest' && !guestEndOk)}>
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={inviting} onDismiss={() => setInviting(false)}>
          <Dialog.Title>Invite someone</Dialog.Title>
          <Dialog.ScrollArea style={{ maxHeight: 460 }}>
            <ScrollView>
              <Text variant="labelMedium" style={styles.label}>Who's it for?</Text>
              <View style={styles.chips}>
                {INVITE_ROLES.map((r) => (
                  <Chip key={r} testID={`invite-role-${r}`} selected={inviteRole === r} showSelectedOverlay onPress={() => setInviteRole(r)}>
                    {ROLE_LABELS[r]}
                  </Chip>
                ))}
              </View>
              <Text variant="bodySmall" style={[muted, { marginTop: 8 }]}>
                A guest can't join with a code: invite them as a member, then make them a guest with an end date.
              </Text>
              <List.Accordion testID="invite-advanced" title="Advanced" description="How long the code lasts, how many can use it">
                <Text variant="labelMedium" style={styles.label}>Expires in (days)</Text>
                <SegmentedButtons
                  value={inviteDays}
                  onValueChange={setInviteDays}
                  density="small"
                  buttons={['1', '7', '30', '90'].map((d) => ({ value: d, label: d, testID: `invite-expiry-${d}` }))}
                />
                <TextInput
                  testID="invite-max-uses-input"
                  mode="outlined"
                  label="Max uses (blank for unlimited)"
                  value={inviteUses}
                  onChangeText={setInviteUses}
                  keyboardType="numeric"
                  dense
                  style={{ marginTop: 12, marginBottom: 8 }}
                />
              </List.Accordion>
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setInviting(false)}>Cancel</Button>
            <Button testID="invite-create-submit" onPress={makeInvite} loading={creating} disabled={creating}>
              Make code
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
  card: { marginBottom: 16 },
  fold: { marginBottom: 8 },
  title: { fontWeight: '600', marginBottom: 8 },
  label: { marginTop: 12, marginBottom: 6, fontWeight: '500' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  code: { fontFamily: 'monospace', letterSpacing: 3, marginVertical: 8 },
  qr: { alignSelf: 'flex-start', backgroundColor: '#ffffff', padding: 8, borderRadius: 8, marginVertical: 8 },
  mono: { fontFamily: 'monospace', letterSpacing: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
});

export default PeopleScreen;
