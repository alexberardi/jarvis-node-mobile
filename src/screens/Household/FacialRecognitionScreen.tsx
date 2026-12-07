/**
 * Facial recognition for the active household (jarvis-server docs/cc/faces.md): the switch
 * (household admins; the first time on needs the D4 warning accepted), People you may know and
 * how long unreviewed faces are kept, the member's own face (with the faces others saved to them),
 * the guests and the strangers to review. The server enforces every rule; the screen only hides what the caller's role can't use.
 */
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Checkbox,
  Chip,
  Dialog,
  Divider,
  HelperText,
  Icon,
  Portal,
  RadioButton,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import { getCurrentAccessToken } from '../../api/apiClient';
import {
  addGuest,
  claimStranger,
  enrolMe,
  facePictureUrl,
  type FacesState,
  type FacesUpdate,
  forgetMe,
  getFaces,
  ignoreStranger,
  listStrangers,
  problemsOf,
  putFaces,
  removeAddedFaces,
  removeGuest,
  saveStranger,
  type Stranger,
} from '../../api/facesApi';
import { type HouseholdMember, listHouseholdMembers } from '../../api/householdApi';
import { settingErrorMessage } from '../../api/householdSettingsApi';
import { useAuth } from '../../auth/AuthContext';
import { formatLastSeen, parseServerDate } from '../../utils/serverTime';

const DAYS = [7, 30, 90, 365];

/** The three guided shots for a member's own face. */
export const SHOTS = ['Look straight at the camera', 'Turn your head just a little to the left', 'Turn your head just a little to the right'];

/** FacePicture is a guest's or stranger's face crop, loaded with the session's token. */
export const FacePicture = ({ hh, faceId, size = 48 }: { hh: string; faceId: number; size?: number }) => {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size, borderRadius: 10, backgroundColor: theme.colors.surfaceVariant };
  if (!faceId || failed) {
    return (
      <View style={[box, styles.center]}>
        <Icon source="account" size={size / 2} color={theme.colors.onSurfaceVariant} />
      </View>
    );
  }
  return (
    <Image
      accessibilityIgnoresInvertColors
      source={{ uri: facePictureUrl(hh, faceId), headers: { Authorization: `Bearer ${getCurrentAccessToken() ?? ''}` } }}
      style={box}
      onError={() => setFailed(true)}
    />
  );
};

const FacialRecognitionScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const { state: auth } = useAuth();
  const hh = auth.activeHouseholdId ?? '';
  const isAdmin = auth.households.find((h) => h.id === hh)?.role === 'admin';

  const [faces, setFaces] = useState<FacesState | null>(null);
  const [strangers, setStrangers] = useState<Stranger[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [shots, setShots] = useState<string[] | null>(null); // the guided capture, while it runs
  const [naming, setNaming] = useState<{ kind: 'stranger'; s: Stranger } | { kind: 'guest'; photos: string[] } | null>(null);
  const [claiming, setClaiming] = useState<Stranger | null>(null); // "This is…": the member picker, while open

  const load = useCallback(async () => {
    if (!hh) return;
    try {
      const st = await getFaces(hh);
      setFaces(st);
      setStrangers(st.enabled && st.strangers ? await listStrangers(hh) : []);
      setError(null);
    } catch (err) {
      setError(settingErrorMessage(err, 'Could not load facial recognition.'));
    }
  }, [hh]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>, fail: string) => {
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (err) {
      Alert.alert('Facial recognition', settingErrorMessage(err, fail));
      return false;
    } finally {
      setBusy(false);
      await load();
    }
  };

  const update = (change: Partial<FacesUpdate>) =>
    faces &&
    run(
      () => putFaces(hh, { enabled: faces.enabled, strangers: faces.strangers, unreviewed_days: faces.unreviewed_days, ...change }),
      'Could not save facial recognition.',
    );

  const enrol = async (uris: string[]) => {
    setProblems([]);
    setBusy(true);
    try {
      setProblems(problemsOf(await enrolMe(hh, uris)));
    } catch (err) {
      const p = problemsOf(err);
      setProblems(p);
      if (!p.length) Alert.alert('Facial recognition', settingErrorMessage(err, 'Could not add the photos.'));
    } finally {
      setBusy(false);
      await load();
    }
  };

  const takeShot = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera access is off', 'Turn on camera access for Jarvis in system settings, or choose photos instead.');
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], cameraType: ImagePicker.CameraType.front, quality: 1 });
    if (r.canceled || !r.assets?.[0]) return;
    const next = [...(shots ?? []), r.assets[0].uri];
    if (next.length < SHOTS.length) {
      setShots(next);
      return;
    }
    setShots(null);
    await enrol(next);
  };

  const pickPhotos = async (): Promise<string[]> => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 5, quality: 1 });
    return r.canceled ? [] : (r.assets ?? []).slice(0, 5).map((a) => a.uri);
  };

  const confirm = (title: string, message: string, action: string, fn: () => void) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: action, style: 'destructive', onPress: fn },
    ]);

  const muted = { color: theme.colors.onSurfaceVariant };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Facial recognition" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        {error && <HelperText type="error" visible testID="faces-error">{error}</HelperText>}
        {!faces && !error && <ActivityIndicator style={{ marginTop: 32 }} />}
        {faces && (
          <>
            <Card style={styles.card} testID="faces-switch-card">
              <Card.Content>
                <Text variant="bodySmall" style={[muted, styles.gap]}>
                  Jarvis names household members and guests your cameras see. Faces stay on your Jarvis server.
                </Text>
                {isAdmin && !faces.models_installed && (
                  <HelperText type="error" visible testID="faces-models-missing">
                    The face models aren’t installed. Install Face finding and Face recognition on the server’s Models page first.
                  </HelperText>
                )}
                {isAdmin ? (
                  <>
                    <View style={styles.row}>
                      <View style={styles.flex}>
                        <Text variant="bodyLarge">Recognise faces</Text>
                        <Text variant="bodySmall" style={muted}>
                          {faces.enabled ? 'On. Turn it on for each camera in its settings.' : 'Off for the whole household.'}
                        </Text>
                      </View>
                      <Switch
                        testID="faces-enabled"
                        value={faces.enabled}
                        disabled={busy}
                        onValueChange={(on) => (on && !faces.accepted ? setWarning(true) : void update({ enabled: on }))}
                      />
                    </View>
                    {faces.enabled && (
                      <>
                        <View style={[styles.row, { marginTop: 16 }]}>
                          <View style={styles.flex}>
                            <Text variant="bodyLarge">People you may know</Text>
                            <Text variant="bodySmall" style={muted}>
                              Keep the faces of people who aren’t members or guests, so you can name or forget them.
                            </Text>
                          </View>
                          <Switch testID="faces-strangers" value={faces.strangers} disabled={busy} onValueChange={(on) => void update({ strangers: on })} />
                        </View>
                        {faces.strangers && (
                          <>
                            <Text variant="bodySmall" style={[muted, { marginTop: 16, marginBottom: 6 }]}>Forget faces no one reviewed after</Text>
                            <View style={styles.chips}>
                              {DAYS.map((d) => (
                                <Chip key={d} compact selected={faces.unreviewed_days === d} disabled={busy} onPress={() => void update({ unreviewed_days: d })}>
                                  {d === 365 ? 'A year' : `${d} days`}
                                </Chip>
                              ))}
                            </View>
                          </>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <Text variant="bodyMedium" testID="faces-status">
                    {faces.enabled ? 'On for this household.' : 'Off. A household admin can turn it on.'}
                  </Text>
                )}
              </Card.Content>
            </Card>

            <Card style={styles.card} testID="faces-me">
              <Card.Content>
                <Text variant="titleMedium" style={styles.gap}>Your face</Text>
                {shots ? (
                  <>
                    <Text variant="bodyMedium" testID="faces-shot-step">
                      Photo {shots.length + 1} of {SHOTS.length}: {SHOTS[shots.length]}
                    </Text>
                    <View style={[styles.row, { marginTop: 12, justifyContent: 'flex-start' }]}>
                      <Button mode="contained" icon="camera-front" onPress={() => void takeShot()} testID="faces-shot-take">Take photo</Button>
                      <Button onPress={() => setShots(null)} style={{ marginLeft: 8 }}>Cancel</Button>
                    </View>
                  </>
                ) : (
                  <>
                    <Text variant="bodySmall" style={[muted, styles.gap]}>
                      {faces.my_faces === 0
                        ? 'Three photos of yourself in good light: straight on, then with your head turned just a little to the left and to the right. Jarvis keeps only a description of your face, not the photos.'
                        : `${faces.my_faces === 1 ? '1 photo' : `${faces.my_faces} photos`} of you. Add more if Jarvis doesn’t recognise you.`}
                    </Text>
                    <View style={styles.chips}>
                      <Button mode={faces.my_faces ? 'contained-tonal' : 'contained'} icon="camera-front" loading={busy} disabled={busy} onPress={() => setShots([])} testID="faces-me-start">
                        {faces.my_faces ? 'Take more' : 'Take photos'}
                      </Button>
                      <Button icon="image-multiple" disabled={busy} onPress={async () => { const p = await pickPhotos(); if (p.length) await enrol(p); }}>
                        Choose photos
                      </Button>
                    </View>
                    {faces.my_faces > 0 && (
                      <Button
                        textColor={theme.colors.error}
                        style={styles.start}
                        disabled={busy}
                        onPress={() => confirm('Delete your face data?', 'Jarvis forgets your face and the visits it recorded.', 'Delete', () => void run(() => forgetMe(hh), 'Could not delete your face data.'))}
                      >
                        Delete my face data
                      </Button>
                    )}
                  </>
                )}
                {(faces.added_faces ?? []).map((a) => (
                  <View key={a.id} style={[styles.row, styles.item]} testID={`faces-added-${a.id}`}>
                    <Text variant="bodySmall" style={styles.flex}>
                      Added from the door by {a.by_name || 'a household admin'}
                      {day(a.at) && `, ${day(a.at)}`}. Not you? Remove it.
                    </Text>
                    <Button compact textColor={theme.colors.error} disabled={busy}
                      onPress={() => confirm('Remove this face?', 'Jarvis stops recognising this face as you. Your own photos stay.', 'Remove', () => void run(() => removeAddedFaces(hh, a.id), 'Could not remove the face.'))}>
                      Remove
                    </Button>
                  </View>
                ))}
                {problems.length > 0 && (
                  <View testID="faces-problems" style={{ marginTop: 8 }}>
                    <Text variant="labelLarge" style={{ color: theme.colors.error }}>Some photos couldn’t be used</Text>
                    {problems.map((p) => <Text key={p} variant="bodySmall" style={muted}>{p}</Text>)}
                  </View>
                )}
              </Card.Content>
            </Card>

            {(isAdmin || faces.guests.length > 0) && (
              <Card style={styles.card} testID="faces-guests">
                <Card.Content>
                  <Text variant="titleMedium" style={styles.gap}>Guests</Text>
                  {faces.guests.length === 0 && (
                    <Text variant="bodySmall" style={muted}>No guests yet. Add someone who visits often, or save someone from People you may know.</Text>
                  )}
                  {faces.guests.map((g, i) => (
                    <React.Fragment key={g.id}>
                      {i > 0 && <Divider />}
                      <View style={[styles.row, styles.item]}>
                        <FacePicture hh={hh} faceId={g.face_id} size={40} />
                        <Text variant="bodyLarge" style={[styles.flex, { marginLeft: 12 }]} numberOfLines={1}>{g.name}</Text>
                        {isAdmin && (
                          <Button compact textColor={theme.colors.error} disabled={busy}
                            onPress={() => confirm(`Remove ${g.name}?`, 'Their faces, pictures and visits are deleted now.', 'Remove', () => void run(() => removeGuest(hh, g.id), 'Could not remove the guest.'))}>
                            Remove
                          </Button>
                        )}
                      </View>
                    </React.Fragment>
                  ))}
                  {isAdmin && (
                    <Button mode="contained-tonal" icon="account-plus" style={[styles.start, { marginTop: 8 }]} disabled={busy}
                      onPress={async () => { const p = await pickPhotos(); if (p.length) setNaming({ kind: 'guest', photos: p }); }} testID="faces-add-guest">
                      Add a guest
                    </Button>
                  )}
                </Card.Content>
              </Card>
            )}

            {faces.enabled && faces.strangers && (
              <Card style={styles.card} testID="faces-strangers-card">
                <Card.Content>
                  <Text variant="titleMedium" style={styles.gap}>People you may know</Text>
                  {strangers.length === 0 && (
                    <Text variant="bodySmall" style={muted}>No one new yet. Faces your cameras see that aren’t a member or guest show up here.</Text>
                  )}
                  {strangers.map((s, i) => (
                    <React.Fragment key={s.id}>
                      {i > 0 && <Divider />}
                      <View style={styles.item} testID={`stranger-${s.id}`}>
                        <View style={styles.row}>
                          <FacePicture hh={hh} faceId={s.face_id} size={56} />
                          <View style={[styles.flex, { marginLeft: 12 }]}>
                            <Text variant="bodyLarge">{s.visits === 1 ? 'Seen once' : `Seen ${s.visits} times`}</Text>
                            <Text variant="bodySmall" style={muted}>Last {formatLastSeen(s.last_seen, true)}</Text>
                          </View>
                        </View>
                        <View style={[styles.chips, { marginTop: 8 }]}>
                          <Button compact disabled={busy} onPress={() => void run(() => claimStranger(hh, s.id), 'Could not add it to your face.')}>That’s me</Button>
                          {isAdmin && (
                            <>
                              <Button compact disabled={busy} onPress={() => setClaiming(s)}>This is…</Button>
                              <Button compact mode="contained-tonal" disabled={busy} onPress={() => setNaming({ kind: 'stranger', s })}>Save as guest</Button>
                              <Button compact textColor={theme.colors.error} disabled={busy}
                                onPress={() => confirm('Forget this person?', 'Their faces, pictures and visits are deleted now.', 'Forget', () => void run(() => ignoreStranger(hh, s.id), 'Could not forget them.'))}>
                                Forget
                              </Button>
                            </>
                          )}
                        </View>
                      </View>
                    </React.Fragment>
                  ))}
                </Card.Content>
              </Card>
            )}
          </>
        )}
      </ScrollView>

      <WarningDialog
        visible={warning}
        busy={busy}
        onDismiss={() => setWarning(false)}
        onAccept={async (region) => {
          if (await update({ enabled: true, accept_warning: true, region })) setWarning(false);
        }}
      />
      <MemberDialog
        hh={hh}
        token={auth.accessToken ?? ''}
        stranger={claiming}
        busy={busy}
        onDismiss={() => setClaiming(null)}
        onSave={async (m) => {
          if (claiming && (await run(() => claimStranger(hh, claiming.id, m.user_id), 'Could not save it to them.'))) setClaiming(null);
        }}
      />
      <NameDialog
        visible={naming !== null}
        title={naming?.kind === 'guest' ? 'Add a guest' : 'Save as a guest'}
        busy={busy}
        onDismiss={() => setNaming(null)}
        onSave={async (name) => {
          if (!naming) return;
          const ok =
            naming.kind === 'stranger'
              ? await run(() => saveStranger(hh, naming.s.id, name), 'Could not save the guest.')
              : await run(async () => {
                  const r = await addGuest(hh, name, naming.photos);
                  const p = problemsOf(r);
                  if (p.length) Alert.alert(`Added ${name}`, p.join('\n'));
                }, 'Could not add the guest.');
          if (ok) setNaming(null);
        }}
      />
    </View>
  );
};

/** The warning an admin accepts before facial recognition first turns on (D4). Not legal advice. */
const WarningDialog = ({ visible, busy, onDismiss, onAccept }: { visible: boolean; busy: boolean; onDismiss: () => void; onAccept: (region: string) => void }) => {
  const [region, setRegion] = useState('');
  const [agreed, setAgreed] = useState(false);
  const ready = agreed && region.trim() !== '';
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} testID="faces-warning">
        <Dialog.Title>Before you turn on facial recognition</Dialog.Title>
        <Dialog.ScrollArea style={{ paddingHorizontal: 24 }}>
          <ScrollView>
            <Text variant="bodyMedium" style={styles.gap}>
              Jarvis will store the faces of people who come to your cameras, including visitors who haven’t agreed to it. Faces stay on your Jarvis server.
            </Text>
            <Text variant="bodyMedium" style={styles.gap}>
              Some places restrict this or require consent first, for example Illinois (BIPA), the EU and the UK. Your household is responsible for checking the law where you live. This isn’t legal advice.
            </Text>
            <TextInput mode="outlined" dense label="Where is your household? (state or country)" value={region} onChangeText={setRegion} maxLength={100} testID="faces-region" />
            <Checkbox.Item label="I’ve read this and accept it for my household." status={agreed ? 'checked' : 'unchecked'} onPress={() => setAgreed(!agreed)} position="leading" testID="faces-accept" labelStyle={{ textAlign: 'left' }} />
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss} disabled={busy}>Cancel</Button>
          <Button onPress={() => onAccept(region.trim())} disabled={!ready || busy} loading={busy} testID="faces-turn-on">Turn on</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

/** day is a server time as "Dec 7", or '' when it can't be read. */
const day = (at: string) => parseServerDate(at)?.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) ?? '';

const memberName = (m: HouseholdMember) => m.display_name || m.username || m.email;

/** "This is…": a household admin saves a stranger to a member, who is told and can remove it. */
const MemberDialog = ({ hh, token, stranger, busy, onDismiss, onSave }: {
  hh: string; token: string; stranger: Stranger | null; busy: boolean; onDismiss: () => void; onSave: (m: HouseholdMember) => void;
}) => {
  const [members, setMembers] = useState<HouseholdMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    if (!stranger) return;
    let live = true;
    setPicked('');
    setMembers(null);
    setError(null);
    listHouseholdMembers(hh, token)
      .then((list) => live && setMembers(list))
      .catch((err) => live && setError(settingErrorMessage(err, 'Could not load the members.')));
    return () => { live = false; };
  }, [stranger, hh, token]);
  const member = members?.find((m) => String(m.user_id) === picked);
  return (
    <Portal>
      <Dialog visible={stranger !== null} onDismiss={onDismiss} testID="faces-member-dialog">
        <Dialog.Title>Who is this?</Dialog.Title>
        <Dialog.ScrollArea style={{ paddingHorizontal: 24 }}>
          <ScrollView>
            <View style={[styles.row, { marginVertical: 12 }]}>
              {stranger && <FacePicture hh={hh} faceId={stranger.face_id} size={56} />}
              <Text variant="bodySmall" style={[styles.flex, { marginLeft: 12 }]}>
                Jarvis recognises them as this member from now on. They get a notification and can remove the face if it isn’t them.
              </Text>
            </View>
            {error && <HelperText type="error" visible testID="faces-members-error">{error}</HelperText>}
            {!members && !error && <ActivityIndicator style={{ marginVertical: 12 }} />}
            {members && (
              <RadioButton.Group value={picked} onValueChange={setPicked}>
                {members.map((m) => (
                  <RadioButton.Item key={m.user_id} label={memberName(m)} value={String(m.user_id)} position="leading" labelStyle={{ textAlign: 'left' }} testID={`faces-member-${m.user_id}`} />
                ))}
              </RadioButton.Group>
            )}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss} disabled={busy}>Cancel</Button>
          <Button onPress={() => member && onSave(member)} disabled={!member || busy} loading={busy} testID="faces-member-save">Save</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const NameDialog = ({ visible, title, busy, onDismiss, onSave }: { visible: boolean; title: string; busy: boolean; onDismiss: () => void; onSave: (name: string) => void }) => {
  const [name, setName] = useState('');
  useEffect(() => {
    if (visible) setName('');
  }, [visible]);
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Content>
          <TextInput mode="outlined" label="Name" value={name} onChangeText={setName} maxLength={100} autoFocus testID="faces-name" />
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} disabled={busy}>Cancel</Button>
          <Button onPress={() => onSave(name.trim())} disabled={!name.trim() || busy} loading={busy} testID="faces-name-save">Save</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  card: { marginBottom: 12 },
  gap: { marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  flex: { flex: 1, marginRight: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  item: { paddingVertical: 10 },
  start: { alignSelf: 'flex-start' },
  center: { alignItems: 'center', justifyContent: 'center' },
});

export default FacialRecognitionScreen;
