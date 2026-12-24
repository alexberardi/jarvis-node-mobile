import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Dialog,
  HelperText,
  Icon,
  IconButton,
  Portal,
  Snackbar,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import { deleteSkill, listSkills, reviseSkill, trySkill, updateSkill, type Skill, type SkillChange } from '../../api/skillsApi';
import { useAuth } from '../../auth/AuthContext';
import { Advanced, SayItBox } from '../../components/SayIt';
import StatusTag from '../../components/StatusTag';

const detailOf = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? fallback;

/**
 * SkillsScreen is the member's skills and the household's shared ones (jarvis-server
 * SKILLS-AND-MCP-SERVER.md S5; docs/SIMPLE-SETUP.md, "Things you've taught Jarvis"), with the
 * drafts made in chat waiting for Save. The box drafts a new one in chat; here they are edited,
 * tried and removed, and a skill's instructions, phrases, sharing and "may send" are under its
 * Advanced fold.
 */
const SkillsScreen = () => {
  const navigation = useNavigation();
  const theme = useTheme();
  const qc = useQueryClient();
  const hh = useAuth().state.activeHouseholdId ?? '';
  const key = ['skills', hh];
  const q = useQuery({ queryKey: key, queryFn: () => listSkills(hh), enabled: !!hh });
  const [editing, setEditing] = useState<Skill | null>(null);
  const [removing, setRemoving] = useState<Skill | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const reload = () => qc.invalidateQueries({ queryKey: key });

  const remove = async () => {
    if (!removing) return;
    try {
      await deleteSkill(hh, removing.id);
      setRemoving(null);
      await reload();
    } catch (err) {
      setRemoving(null);
      setError(detailOf(err, "Couldn't delete it."));
    }
  };

  const drafts = q.data?.drafts ?? [];
  const saved = q.data?.skills ?? [];
  const card = (s: Skill) => (
    <SkillCard key={s.id} hh={hh} skill={s} onEdit={() => setEditing(s)} onRemove={() => setRemoving(s)} onError={setError} onNote={setNote} />
  );
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Things you’ve taught Jarvis" />
      </Appbar.Header>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}>
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Your own way of doing things. Jarvis uses them when they fit.
        </Text>
        <SayItBox
          testID="skills-say-it"
          label="Teach Jarvis something"
          action="Teach"
          lead="Make a skill: "
          hint="Jarvis writes it up and shows you before it starts using it. You can also say “remember how to do that” after any chat."
          example="Make a skill for my grocery list, sorted by aisle"
        />
        {q.isLoading && <ActivityIndicator style={styles.loading} />}
        {q.isError && (
          <View style={styles.empty}>
            <Text variant="bodyMedium">{detailOf(q.error, "Couldn't load your skills.")}</Text>
            <Button onPress={() => q.refetch()}>Try again</Button>
          </View>
        )}
        {q.isSuccess && saved.length === 0 && drafts.length === 0 && (
          <View style={styles.empty} testID="skills-empty">
            <Icon source="star-four-points-outline" size={32} color={theme.colors.onSurfaceVariant} />
            <Text variant="titleMedium">No skills yet</Text>
            <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
              Teach Jarvis something above, or say “make a skill for …” in chat. Jarvis drafts it; you try it and save it.
            </Text>
          </View>
        )}
        {drafts.length > 0 && (
          <>
            <Text variant="titleSmall" style={styles.section}>Drafts</Text>
            <Text variant="bodySmall" style={[styles.sectionHint, { color: theme.colors.onSurfaceVariant }]}>
              Jarvis drafted these in chat. They aren't used until you save them.
            </Text>
            {drafts.map(card)}
          </>
        )}
        {saved.length > 0 && (
          <>
            <Text variant="titleSmall" style={styles.section}>Saved</Text>
            {saved.map(card)}
          </>
        )}
      </ScrollView>
      {/* Over the list, so a tap far down the page still shows what happened. */}
      <Snackbar visible={!!error || !!note} onDismiss={() => { setError(''); setNote(''); }} duration={error ? 6000 : 4000}
        testID={error ? 'skills-error' : 'skills-note'}>
        {error || note}
      </Snackbar>

      <Portal>
        {editing && <EditDialog hh={hh} skill={editing} onSaved={reload} onClose={() => setEditing(null)} />}
        <Dialog visible={!!removing} onDismiss={() => setRemoving(null)}>
          <Dialog.Title>Delete {removing?.name}?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {removing?.visibility === 'household' ? 'It is shared, so it goes for everyone in the household.' : 'Jarvis stops using it.'}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRemoving(null)}>Keep it</Button>
            <Button textColor={theme.colors.error} onPress={() => void remove()} testID="skills-remove-confirm">Delete</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
};

const SkillCard = ({ hh, skill: s, onEdit, onRemove, onError, onNote }: {
  hh: string; skill: Skill; onEdit: () => void; onRemove: () => void; onError: (e: string) => void; onNote: (n: string) => void;
}) => {
  const theme = useTheme();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const blocked = s.missing.length > 0;

  const run = async (what: string, fn: () => Promise<unknown>, fallback: string) => {
    setBusy(what);
    onError('');
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['skills', hh] });
    } catch (err) {
      onError(detailOf(err, fallback));
    } finally {
      setBusy(null);
    }
  };
  const change = (what: string, body: SkillChange, fallback: string) => run(what, () => updateSkill(hh, s.id, body), fallback);

  return (
    <Card mode="outlined" style={styles.card} testID={`skill-${s.id}`}>
      <Card.Content style={styles.row}>
        <View style={styles.flex}>
          <Text variant="titleMedium">{s.name}</Text>
          {!s.saved ? (
            <View style={styles.tags}>
              <StatusTag label="Draft" tone="need" />
            </View>
          ) : (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {s.mine
                ? s.visibility === 'household' ? 'Yours · shared with the family' : 'Yours'
                : `Shared with the family by ${s.owner_name || 'someone at home'}`}
            </Text>
          )}
        </View>
        {s.can_edit && <IconButton icon="pencil-outline" accessibilityLabel={`Edit ${s.name}`} onPress={onEdit} testID={`skill-${s.id}-edit`} />}
        {s.can_edit && <IconButton icon="delete-outline" accessibilityLabel={`Delete ${s.name}`} onPress={onRemove} testID={`skill-${s.id}-delete`} />}
      </Card.Content>
      <Card.Content style={styles.body}>
        {blocked && (
          <View style={[styles.missing, { backgroundColor: theme.colors.tertiaryContainer }]} testID={`skill-${s.id}-missing`}>
            <Text variant="titleSmall" style={{ color: theme.colors.onTertiaryContainer }}>Needs something you haven't connected</Text>
            {s.missing.map((m) => (
              <Text key={m.what} variant="bodySmall" style={{ color: theme.colors.onTertiaryContainer }}>• {m.what} ({m.why})</Text>
            ))}
            <Text variant="bodySmall" style={{ color: theme.colors.onTertiaryContainer }}>Add it under Household → Connectors.</Text>
          </View>
        )}
        <Advanced testID={`skill-${s.id}-advanced`} summary="Instructions text, trigger phrases, sharing, what it may send">
          {!!s.when_to_use && (
            <View>
              <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>When to use it</Text>
              <Text variant="bodyMedium">{s.when_to_use}</Text>
            </View>
          )}
          {s.examples.length > 0 && (
            <View>
              <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>Ask like</Text>
              <View style={styles.tags}>
                {s.examples.map((e) => <StatusTag key={e} label={`“${e}”`} tone="off" />)}
              </View>
            </View>
          )}
          <View>
            <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>Instructions</Text>
            <Text variant="bodyMedium" selectable>{s.instructions}</Text>
          </View>
          {s.mine && (
            <View style={styles.switches}>
              <View style={styles.row}>
                <Text variant="bodyMedium" style={styles.flex}>May send to others</Text>
                <Switch
                  value={s.may_send} disabled={busy !== null} accessibilityLabel="May send to others" testID={`skill-${s.id}-may-send`}
                  onValueChange={(v) => void change('send', { may_send: v }, "Couldn't change it.")}
                />
              </View>
              {s.saved && (
                <View style={styles.row}>
                  <Text variant="bodyMedium" style={styles.flex}>Share with the family</Text>
                  <Switch
                    value={s.visibility === 'household'} disabled={busy !== null} accessibilityLabel="Share with the family"
                    testID={`skill-${s.id}-share`}
                    onValueChange={(v) => void change('share', { visibility: v ? 'household' : 'private' }, "Couldn't change sharing.")}
                  />
                </View>
              )}
            </View>
          )}
        </Advanced>
      </Card.Content>
      <Card.Actions style={styles.actions}>
        <Button
          icon="play" disabled={blocked || busy === 'try'} loading={busy === 'try'} testID={`skill-${s.id}-try`}
          onPress={() => void run('try', async () => onNote((await trySkill(hh, s.id)).message), "Couldn't try it.")}
        >
          Try it
        </Button>
        {!s.saved && (
          <Button mode="contained" disabled={blocked || busy === 'save'} loading={busy === 'save'} testID={`skill-${s.id}-save`}
            onPress={() => void change('save', { saved: true }, "Couldn't save it.")}>
            Save
          </Button>
        )}
      </Card.Actions>
    </Card>
  );
};

// EditDialog renders in Paper's Portal, outside the QueryClientProvider (App.tsx): no query
// hooks here, so the screen hands in its reload.
const EditDialog = ({ hh, skill, onSaved, onClose }: { hh: string; skill: Skill; onSaved: () => Promise<unknown>; onClose: () => void }) => {
  const [name, setName] = useState(skill.name);
  const [when, setWhen] = useState(skill.when_to_use);
  const [examples, setExamples] = useState(skill.examples.join('\n'));
  const [instructions, setInstructions] = useState(skill.instructions);
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState<'rewrite' | 'save' | null>(null);
  const [error, setError] = useState('');

  const rewrite = async () => {
    setBusy('rewrite');
    setError('');
    try {
      const r = await reviseSkill(hh, skill.id, ask.trim());
      setName(r.name);
      setWhen(r.when_to_use);
      setExamples(r.examples.join('\n'));
      setInstructions(r.instructions);
      setAsk('');
    } catch (err) {
      setError(detailOf(err, "Jarvis couldn't change it."));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    setError('');
    try {
      await updateSkill(hh, skill.id, {
        name: name.trim(), when_to_use: when.trim(), instructions: instructions.trim(),
        examples: examples.split('\n').map((e) => e.trim()).filter(Boolean),
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(detailOf(err, "Couldn't save it."));
      setBusy(null);
    }
  };

  return (
    <Dialog visible onDismiss={() => !busy && onClose()}>
      <Dialog.Title>Edit {skill.name}</Dialog.Title>
      <Dialog.ScrollArea style={styles.dialogArea}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <View style={[styles.row, styles.field]}>
            <TextInput label="Describe the change" mode="outlined" value={ask} onChangeText={setAsk} style={styles.flex} testID="skill-edit-ask" />
            <Button onPress={() => void rewrite()} disabled={!ask.trim() || busy !== null} loading={busy === 'rewrite'} testID="skill-edit-rewrite">
              Rewrite
            </Button>
          </View>
          <HelperText type="info">Like “also text me when it's done”. Jarvis rewrites it; nothing changes until you save.</HelperText>
          <TextInput label="Name" mode="outlined" value={name} onChangeText={setName} maxLength={60} testID="skill-edit-name" />
          <TextInput label="When to use it" mode="outlined" value={when} onChangeText={setWhen} multiline style={styles.field} testID="skill-edit-when" />
          <TextInput label="Ways you'd ask (one per line)" mode="outlined" value={examples} onChangeText={setExamples} multiline style={styles.field} testID="skill-edit-examples" />
          <TextInput label="Instructions" mode="outlined" value={instructions} onChangeText={setInstructions} multiline style={styles.field} testID="skill-edit-instructions" />
          {!!error && <HelperText type="error" visible testID="skill-edit-error">{error}</HelperText>}
        </ScrollView>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button onPress={onClose} disabled={busy !== null}>Cancel</Button>
        <Button mode="contained" onPress={() => void save()} loading={busy === 'save'} disabled={!name.trim() || !instructions.trim() || busy !== null} testID="skill-edit-save">
          Save changes
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 12 },
  section: { marginTop: 8, marginBottom: 4 },
  sectionHint: { marginBottom: 8 },
  card: { marginBottom: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1, gap: 2 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  body: { gap: 10, marginTop: 4 },
  missing: { borderRadius: 8, padding: 10, gap: 2 },
  actions: { justifyContent: 'flex-start' },
  switches: { gap: 4 },
  loading: { marginTop: 32 },
  empty: { alignItems: 'center', gap: 8, marginTop: 32, paddingHorizontal: 16 },
  center: { textAlign: 'center' },
  dialogArea: { paddingHorizontal: 24, maxHeight: 520 },
  field: { marginTop: 8 },
});

export default SkillsScreen;
