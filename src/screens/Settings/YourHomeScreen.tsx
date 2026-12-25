import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Appbar, Button, Card, Chip, HelperText, Snackbar, Text, TextInput, useTheme } from 'react-native-paper';

import authApi from '../../api/authApi';
import {
  getPersonaPresets,
  setHouseholdSetting,
  settingErrorMessage,
  type HouseholdSettings,
} from '../../api/householdSettingsApi';
import { useAuth } from '../../auth/AuthContext';
import CameraTurnCard, { turnStateFromSettings } from '../../components/CameraTurnCard';
import HouseholdSwitches, { householdSettingsKey, useHouseholdSettings } from '../../components/HouseholdSwitches';
import HouseRules, { HouseRulesAdvanced, houseRulesKey } from '../../components/HouseRules';
import HouseholdTimezoneCard from '../../components/HouseholdTimezoneCard';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import ScreenAdvanced from '../../components/ScreenAdvanced';
import type { RootStackParamList } from '../../navigation/types';

/** The house rules' switches; memory, web search and the Pantry are on Privacy. */
const HOUSE_RULES = [
  'goals.enabled',
  'proposals.enabled',
  'errands.autonomous_enabled',
  'errands.standing_tasks',
  'watches.enabled',
  'browser.enabled',
] as const;

const INSTRUCTIONS_MAX = 2000;

/**
 * YourHomeScreen is Your home (jarvis-server docs/SIMPLE-SETUP.md; web `pages/HouseholdPage.tsx`):
 * the household's name, where it is, how Jarvis talks here, the house rules and the
 * household's notification limits. Members, presence, phone calls and faces keep their own
 * screens on the Household tab. Any member sees it; only a household admin can change it.
 */
const YourHomeScreen = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const theme = useTheme();
  const qc = useQueryClient();
  const { state } = useAuth();
  const { hh, isAdmin, query } = useHouseholdSettings();
  const household = state.households.find((h) => h.id === hh);
  const data = query.data;
  const reload = () => qc.invalidateQueries({ queryKey: householdSettingsKey(hh) });
  const [toast, setToast] = useState('');
  // Each message gets a fresh Snackbar: Paper arms its hide timer only when visible turns on, so a toast
  // that replaces another would otherwise vanish when the first one's 4 s run out.
  const [toastKey, setToastKey] = useState(0);
  const showToast = useCallback((t: string) => {
    setToast(t);
    setToastKey((k) => k + 1);
  }, []);
  const refresh = () => {
    void query.refetch();
    void qc.invalidateQueries({ queryKey: houseRulesKey(hh) });
  };
  const turn = data && 'cameras.turn_url' in data ? turnStateFromSettings(data) : undefined;

  return (
    <KeyboardSafeView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Your home" />
      </Appbar.Header>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={refresh} />}
        testID="your-home-screen"
      >
        <Text variant="bodyMedium" style={[styles.intro, { color: theme.colors.onSurfaceVariant }]}>
          Its name, where it is, how Jarvis talks here and the rules it follows.
        </Text>
        {household && <NameCard id={hh} name={household.name} canEdit={isAdmin} />}
        {data && (
          <>
            <PlaceCard hh={hh} saved={data['household.location'] ?? ''} canEdit={isAdmin} />
            <HouseholdTimezoneCard
              householdId={hh}
              value={typeof data['household.timezone'] === 'string' ? data['household.timezone'] : undefined}
              loading={false}
              canEdit={isAdmin}
              onChanged={reload}
            />
            <VoiceCard hh={hh} saved={data['persona.household_prompt'] ?? ''} canEdit={isAdmin} />
          </>
        )}
        <HouseholdSwitches
          id="house-rules"
          title="House rules"
          description="Plain sentences Jarvis always follows, and what it may do here on its own."
          keys={HOUSE_RULES}
          before={!!hh && <HouseRules key={hh} hh={hh} canEdit={isAdmin} onToast={showToast} />}
        />
        <Card mode="outlined" style={styles.card} testID="your-home-notifications">
          <Card.Content style={styles.gap}>
            <Text variant="titleMedium">Notifications</Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              How often Jarvis may get the household's attention: a daily limit, quiet nights and an evening summary
              of what it held back. Reminders, medication and safety alerts always come through.
            </Text>
            <Text variant="bodyMedium">
              Only the person who set up Jarvis can change these, on Jarvis on your computer. Each person picks their
              own alerts in this app's settings.
            </Text>
          </Card.Content>
        </Card>
        <ScreenAdvanced id="home">
          <HouseRulesAdvanced hh={hh} />
          {data && 'autonomy.instructions' in data && (
            <InstructionsBox hh={hh} saved={data['autonomy.instructions'] ?? ''} canEdit={isAdmin} />
          )}
          {isAdmin && turn ? (
            <CameraTurnCard householdId={hh} state={turn} loading={false} onChanged={reload} />
          ) : (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              The server cameras use for live view away from home. A household admin sets it here.
            </Text>
          )}
        </ScreenAdvanced>
      </ScrollView>
      <Snackbar key={toastKey} visible={!!toast} onDismiss={() => setToast('')} duration={4000} testID="your-home-toast">
        {toast}
      </Snackbar>
    </KeyboardSafeView>
  );
};

const AdminNote = () => {
  const theme = useTheme();
  return (
    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
      Only a household admin can change this.
    </Text>
  );
};

/** A text setting with a Save button: saving the unchanged value is a no-op. */
const useTextSetting = (hh: string, key: keyof HouseholdSettings, saved: string) => {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const value = draft ?? saved;
  const save = async () => {
    const next = value.trim();
    setSaving(true);
    setError('');
    try {
      await setHouseholdSetting(hh, key, next as never);
      qc.setQueryData<HouseholdSettings>(householdSettingsKey(hh), (old) => (old ? { ...old, [key]: next } : old));
      setDraft(null);
    } catch (err) {
      setError(settingErrorMessage(err, "Couldn't save it."));
    } finally {
      setSaving(false);
    }
  };
  return { value, setDraft, save, saving, error, dirty: value.trim() !== saved.trim() };
};

const NameCard = ({ id, name, canEdit }: { id: string; name: string; canEdit: boolean }) => {
  const { state, fetchHouseholds } = useAuth();
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const next = value.trim();
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await authApi.patch(`/households/${id}`, { name: next }, { headers: { Authorization: `Bearer ${state.accessToken}` } });
      await fetchHouseholds();
    } catch (err) {
      setError(settingErrorMessage(err, "Couldn't rename it."));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content style={styles.gap}>
        <Text variant="titleMedium">Name</Text>
        <View style={styles.inputRow}>
          <TextInput testID="household-name-input" mode="outlined" dense value={value} onChangeText={setValue}
            style={styles.flex} disabled={!canEdit} accessibilityLabel="Household name" />
          {canEdit && (
            <Button testID="household-save-name" mode="contained-tonal" compact onPress={() => void save()} loading={saving}
              disabled={saving || !next || next === name}>
              Save
            </Button>
          )}
        </View>
        {!!error && <HelperText type="error" visible>{error}</HelperText>}
        {!canEdit && <AdminNote />}
      </Card.Content>
    </Card>
  );
};

const PlaceCard = ({ hh, saved, canEdit }: { hh: string; saved: string; canEdit: boolean }) => {
  const theme = useTheme();
  const s = useTextSetting(hh, 'household.location', saved);
  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content style={styles.gap}>
        <Text variant="titleMedium">Where it is</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          Your town, so Jarvis finds the nearby business when it looks up a phone number. Not a street address:
          "Springfield, IL" or a ZIP code is enough.
        </Text>
        <View style={styles.inputRow}>
          <TextInput testID="household-location-input" mode="outlined" dense value={s.value} onChangeText={s.setDraft}
            placeholder="Springfield, IL 62704" autoCapitalize="words" style={styles.flex} disabled={!canEdit}
            accessibilityLabel="Where it is" />
          {canEdit && (
            <Button testID="household-save-location" mode="contained-tonal" compact onPress={() => void s.save()}
              loading={s.saving} disabled={s.saving || !s.dirty}>
              Save
            </Button>
          )}
        </View>
        {!!s.error && <HelperText type="error" visible>{s.error}</HelperText>}
        {!canEdit && <AdminNote />}
      </Card.Content>
    </Card>
  );
};

const VoiceCard = ({ hh, saved, canEdit }: { hh: string; saved: string; canEdit: boolean }) => {
  const theme = useTheme();
  const s = useTextSetting(hh, 'persona.household_prompt', saved);
  // Best effort: the box works without the starter chips.
  const presets = useQuery({ queryKey: ['persona-presets', hh], queryFn: () => getPersonaPresets(hh), enabled: !!hh });
  const max = presets.data?.max_chars || 2000;
  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content style={styles.gap}>
        <Text variant="titleMedium">How Jarvis talks</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          Its tone and personality here. This shapes how it speaks, not what it can do. Tap a starter to try it on,
          then change the wording however you like.
        </Text>
        {!!presets.data?.presets?.length && (
          <View style={styles.chips}>
            {presets.data.presets.map((p) => (
              <Chip key={p.id} testID={`persona-preset-${p.id}`} compact mode="outlined"
                icon={p.id === presets.data?.default_preset_id ? 'restore' : undefined}
                selected={s.value.trim() === p.text.trim()} disabled={!canEdit} onPress={() => s.setDraft(p.text)}>
                {p.label}
              </Chip>
            ))}
          </View>
        )}
        <TextInput testID="household-persona-input" mode="outlined" multiline value={s.value} onChangeText={s.setDraft}
          maxLength={max} placeholder="Describe how Jarvis should sound…" disabled={!canEdit}
          accessibilityLabel="How Jarvis talks" />
        <View style={styles.footer}>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{s.value.length}/{max}</Text>
          {canEdit && (
            <Button testID="household-save-persona" mode="contained-tonal" compact onPress={() => void s.save()}
              loading={s.saving} disabled={s.saving || !s.dirty}>
              Save
            </Button>
          )}
        </View>
        {!!s.error && <HelperText type="error" visible>{s.error}</HelperText>}
        {!canEdit && <AdminNote />}
      </Card.Content>
    </Card>
  );
};

/** What Jarvis checks, beside the house rules, before it acts on its own (autonomy.instructions). */
const InstructionsBox = ({ hh, saved, canEdit }: { hh: string; saved: string; canEdit: boolean }) => {
  const theme = useTheme();
  const s = useTextSetting(hh, 'autonomy.instructions', saved);
  return (
    <View style={styles.gap}>
      <Text variant="bodyLarge">Instructions for working on its own</Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        Before an errand step or a "Just do it" trigger runs without asking, Jarvis checks it against these, the
        house rules and what was asked. Anything that goes against them asks first.
      </Text>
      <TextInput testID="house-rules-instructions" mode="outlined" multiline value={s.value} onChangeText={s.setDraft}
        maxLength={INSTRUCTIONS_MAX} disabled={!canEdit} accessibilityLabel="Instructions for working on its own"
        placeholder="Never spend money without asking. No music after 9 PM." />
      {canEdit && (
        <View style={styles.footer}>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {s.value.length}/{INSTRUCTIONS_MAX}
          </Text>
          <Button testID="house-rules-save" mode="contained-tonal" compact onPress={() => void s.save()}
            loading={s.saving} disabled={s.saving || !s.dirty}>
            Save
          </Button>
        </View>
      )}
      {!!s.error && <HelperText type="error" visible>{s.error}</HelperText>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  intro: { marginBottom: 12 },
  card: { marginBottom: 12 },
  gap: { gap: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});

export default YourHomeScreen;
