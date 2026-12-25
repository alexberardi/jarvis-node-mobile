import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, Divider, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { listHouseholdMembers } from '../api/householdApi';
import { settingErrorMessage } from '../api/householdSettingsApi';
import { addHouseRule, deleteHouseRule, listHouseRules, type HouseRule } from '../api/houseRulesApi';
import { useAuth } from '../auth/AuthContext';

const MAX_LENGTH = 300;

export const houseRulesKey = (hh: string) => ['house-rules', hh];

const useHouseRules = (hh: string) =>
  useQuery({ queryKey: houseRulesKey(hh), queryFn: () => listHouseRules(hh), enabled: !!hh });

interface Draft {
  /** The rule being changed; none when adding. */
  old?: HouseRule;
  text: string;
  person: number | null;
}

/**
 * HouseRules is Your home's list of house rules (web `components/account/HouseRules.tsx`): plain
 * sentences, each for everyone or one person, with how Jarvis read it under it. A household admin
 * adds, changes and removes them (cc enforces the same); everyone else reads them. A server
 * without house rules shows nothing here.
 */
const HouseRules = ({ hh, canEdit, onToast }: { hh: string; canEdit: boolean; onToast: (message: string) => void }) => {
  const theme = useTheme();
  const qc = useQueryClient();
  const rules = useHouseRules(hh);
  const [form, setForm] = useState<{ old?: HouseRule } | null>(null);
  const muted = { color: theme.colors.onSurfaceVariant };
  const reload = () => qc.invalidateQueries({ queryKey: houseRulesKey(hh) });

  const save = useMutation({
    // The server has no edit. The new rule is saved before the old one goes, so a rule Jarvis
    // couldn't read never costs the household the one it had.
    mutationFn: async ({ old, text, person }: Draft) => {
      const rule = await addHouseRule(hh, text, person);
      const oldRemoved = !old || (await deleteHouseRule(hh, old.id).then(() => true, () => false));
      return { rule, oldRemoved };
    },
    onSuccess: ({ rule, oldRemoved }, { old }) => {
      void reload();
      setForm(null);
      if (!oldRemoved) onToast('The new rule is saved, but the old one is still here. Remove it from the list.');
      else onToast(`Rule ${old ? 'changed' : 'added'}${rule.enforced ? '' : ' as guidance'}`);
    },
  });
  const remove = useMutation({
    mutationFn: (r: HouseRule) => deleteHouseRule(hh, r.id),
    onSuccess: () => {
      void reload();
      onToast('Rule removed');
    },
    onError: (err) => onToast(settingErrorMessage(err, "Couldn't remove the rule.")),
  });
  const busy = save.isPending || remove.isPending;
  const open = (old?: HouseRule) => {
    save.reset();
    setForm({ old });
  };

  if (rules.data === null) return null;
  const ruleForm = form && (
    <RuleForm
      key={form.old?.id ?? 'new'}
      hh={hh}
      old={form.old}
      saving={save.isPending}
      error={save.isError ? settingErrorMessage(save.error, "Couldn't save the rule. Try again.") : ''}
      onSave={(text, person) => save.mutate({ old: form.old, text, person })}
      onCancel={() => setForm(null)}
    />
  );

  return (
    <View style={styles.gap} testID="house-rules-list">
      {rules.isLoading && <ActivityIndicator accessibilityLabel="Loading house rules" />}
      {rules.isError && !rules.data && (
        <View>
          <HelperText type="error" visible>{settingErrorMessage(rules.error, "Couldn't load the house rules.")}</HelperText>
          <Button testID="house-rules-retry" compact onPress={() => void rules.refetch()}>Try again</Button>
        </View>
      )}
      {rules.data?.length === 0 && <Text variant="bodyMedium" style={muted}>No rules yet.</Text>}
      {rules.data?.map((r) => (canEdit && form?.old?.id === r.id ? <View key={r.id}>{ruleForm}</View> : (
        <View key={r.id} testID={`house-rule-${r.id}`}>
          <Text variant="bodyLarge">{r.text}</Text>
          {!r.enforced && (
            <Text variant="labelMedium" style={{ color: theme.colors.tertiary }}>
              {`Guidance only${r.person_name ? ` · for ${r.person_name}` : ''}`}
            </Text>
          )}
          <Text variant="bodySmall" style={muted}>{r.reading}</Text>
          {canEdit && (
            <View style={[styles.actions, styles.outdent]}>
              <Button testID={`house-rule-edit-${r.id}`} compact disabled={busy} onPress={() => open(r)}
                accessibilityLabel={`Edit “${r.text}”`}>
                Edit
              </Button>
              <Button testID={`house-rule-remove-${r.id}`} compact disabled={busy} onPress={() => remove.mutate(r)}
                accessibilityLabel={`Remove “${r.text}”`}>
                Remove
              </Button>
            </View>
          )}
        </View>
      )))}
      {!!rules.data && (
        <>
          <Text variant="bodySmall" style={muted}>
            A rule for one person holds when Jarvis knows it's them: by their voice, or when they're signed in.
          </Text>
          {canEdit && (form && !form.old ? ruleForm : (
            <Button testID="house-rule-add" mode="contained-tonal" icon="plus" style={styles.start} disabled={busy}
              onPress={() => open()}>
              Add a rule
            </Button>
          ))}
          <Divider />
        </>
      )}
    </View>
  );
};

const RuleForm = ({ hh, old, saving, error, onSave, onCancel }: {
  hh: string;
  old?: HouseRule;
  saving: boolean;
  error: string;
  onSave: (text: string, person: number | null) => void;
  onCancel: () => void;
}) => {
  const theme = useTheme();
  const { state } = useAuth();
  const [text, setText] = useState(old?.text ?? '');
  const [person, setPerson] = useState<number | null>(old?.person_id ?? null);
  const members = useQuery({
    queryKey: ['household-members', hh],
    queryFn: () => listHouseholdMembers(hh, state.accessToken ?? ''),
  });
  const people = (members.data ?? []).map((m) => ({ id: m.user_id, name: m.display_name || m.username }));
  // The rule's own person stays pickable while the members load (or if they have left).
  if (old?.person_id && !people.some((p) => p.id === old.person_id)) {
    people.push({ id: old.person_id, name: old.person_name ?? 'One member' });
  }
  const next = text.trim();
  const same = !!old && next === old.text && person === old.person_id;

  return (
    <View style={styles.gap} testID="house-rule-form">
      <TextInput testID="house-rule-text" mode="outlined" label="Rule" multiline value={text} onChangeText={setText}
        maxLength={MAX_LENGTH} placeholder="Riley can't change the thermostat." disabled={saving} />
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        Jarvis reads it when you save and shows how it read it.
      </Text>
      <Text variant="labelLarge">Who it's for</Text>
      <View style={styles.chips}>
        {[{ id: null, name: 'Everyone' }, ...people].map((p) => (
          <Chip key={p.id ?? 'everyone'} testID={`house-rule-for-${p.id ?? 'everyone'}`} mode="outlined"
            selected={person === p.id} showSelectedOverlay disabled={saving} onPress={() => setPerson(p.id)}>
            {p.name}
          </Chip>
        ))}
      </View>
      {members.isError && (
        <View>
          <HelperText type="error" visible>Couldn't load who lives here.</HelperText>
          <Button compact onPress={() => void members.refetch()}>Try again</Button>
        </View>
      )}
      {!!error && <HelperText type="error" visible testID="house-rule-error">{error}</HelperText>}
      <View style={styles.actions}>
        <Button testID="house-rule-save" mode="contained" loading={saving} disabled={!next || same || saving}
          onPress={() => onSave(next, person)}>
          {saving ? 'Reading it…' : 'Save rule'}
        </Button>
        <Button testID="house-rule-cancel" disabled={saving} onPress={onCancel}>Cancel</Button>
      </View>
    </View>
  );
};

/** HouseRulesAdvanced is the technical side of each rule, for the screen's Advanced fold. */
export const HouseRulesAdvanced = ({ hh }: { hh: string }) => {
  const theme = useTheme();
  const rules = useHouseRules(hh);
  if (!rules.data?.length) return null;
  return (
    <View style={styles.gap} testID="house-rules-checks">
      <Text variant="bodyLarge">How each house rule is checked</Text>
      {rules.data.map((r) => (
        <View key={r.id}>
          <Text variant="bodyMedium">{r.text}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{checkedAs(r)}</Text>
        </View>
      ))}
    </View>
  );
};

const checkedAs = ({ limit, person_id }: HouseRule) =>
  limit
    ? [
        `person: ${person_id ?? 'everyone'}`,
        `tools: ${limit.tools.join(', ')}`,
        limit.actions?.length ? `actions: ${limit.actions.join(', ')}` : '',
        limit.device ? `device: ${limit.device}` : '',
      ].filter(Boolean).join(' · ')
    : 'guidance only: auto-review reads it, nothing blocks on it';

const styles = StyleSheet.create({
  gap: { gap: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  // A text button's label starts 8 in from its edge; this lines it up with the rule.
  outdent: { marginLeft: -8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  start: { alignSelf: 'flex-start' },
});

export default HouseRules;
