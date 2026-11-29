import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  Modal,
  HelperText,
  Icon,
  Menu,
  Portal,
  Switch,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';

import type { HouseholdMember } from '../api/householdApi';
import { useAuth } from '../auth/AuthContext';
import { encryptAndPushConfig } from '../services/configPushService';
import { memberDisplayName } from '../utils/userSecret';
import { useKeyboardLift } from '../hooks/useKeyboardLift';

export interface SecretEditDialogProps {
  visible: boolean;
  onDismiss: () => void;
  onSaved: () => void;
  nodeId: string;
  accessToken: string;
  secretKey: string;
  description: string;
  valueType: string;
  scope: string;
  isSet: boolean;
  currentValue?: string;
  enumValues?: string[];
  presets?: Record<string, Record<string, string>>;
  onPresetsAvailable?: (presetValues: Record<string, string>) => void;
  /** Every node the value goes to (Credentials: the ticked nodes); default [nodeId]. */
  nodeIds?: string[];
  /** The field's name for people (friendly_name); default the raw key. */
  title?: string;
  /** Where the value will be saved, said under the input (e.g. "Saves to Kitchen and Office."). */
  savesTo?: string;
  /** Household members for "user"-type secrets. null/undefined means the
   * list couldn't be loaded — the picker degrades to a plain id input. */
  householdMembers?: HouseholdMember[] | null;
}

const SecretEditDialog: React.FC<SecretEditDialogProps> = ({
  visible,
  onDismiss,
  onSaved,
  nodeId,
  accessToken,
  secretKey,
  description,
  valueType,
  scope,
  isSet,
  currentValue,
  enumValues,
  presets,
  onPresetsAvailable,
  householdMembers,
  nodeIds,
  title,
  savesTo,
}) => {
  const targets = nodeIds && nodeIds.length > 0 ? nodeIds : [nodeId];
  // The sheet is pinned to the bottom; neither platform moves it for the keyboard.
  const sheetRef = useRef<View>(null);
  const keyboardLift = useKeyboardLift(sheetRef);
  const [revealed, setRevealed] = useState(false);
  // Push one config to every target; a node that fails is named, the rest still get it.
  const pushToTargets = async (data: Record<string, string>) => {
    if (targets.length === 1) {
      await encryptAndPushConfig(targets[0], 'settings:secrets', data);
      return;
    }
    const failed: string[] = [];
    for (const id of targets) {
      try {
        await encryptAndPushConfig(id, 'settings:secrets', data);
      } catch {
        failed.push(id);
      }
    }
    if (failed.length === targets.length) throw new Error('None of the nodes answered, so nothing was saved.');
    if (failed.length > 0) throw new Error(`Saved, except on ${failed.length} node${failed.length > 1 ? 's' : ''} that didn't answer.`);
  };
  const theme = useTheme();
  const { state: authState } = useAuth();
  const [value, setValue] = useState(currentValue ?? '');
  const [boolValue, setBoolValue] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enumMenuVisible, setEnumMenuVisible] = useState(false);
  const [userMenuVisible, setUserMenuVisible] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    setError(null);

    let finalValue: string;
    if (valueType === 'bool') {
      finalValue = boolValue ? 'true' : 'false';
    } else {
      finalValue = value.trim();
    }

    if (!finalValue && valueType !== 'bool') {
      setError('Value cannot be empty');
      setSaving(false);
      return;
    }

    try {
      const configData: Record<string, string> = { [secretKey]: finalValue };
      if (scope === 'user' && authState.user?.id) {
        configData.__user_id__ = String(authState.user.id);
      }
      await pushToTargets(configData);
      onSaved();

      if (presets && presets[finalValue] && onPresetsAvailable) {
        onPresetsAvailable(presets[finalValue]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    setError(null);

    try {
      await pushToTargets({ [secretKey]: '' });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete');
    } finally {
      setSaving(false);
    }
  };

  const isSecureField =
    secretKey.toLowerCase().includes('key') ||
    secretKey.toLowerCase().includes('token') ||
    secretKey.toLowerCase().includes('password') ||
    secretKey.toLowerCase().includes('secret');

  const hasEnum = enumValues && enumValues.length > 0;

  const renderInput = () => {
    if (valueType === 'bool') {
      return (
        <View style={styles.switchRow}>
          <Text variant="bodyMedium">Enabled</Text>
          <Switch value={boolValue} onValueChange={setBoolValue} />
        </View>
      );
    }

    if (valueType === 'user') {
      if (householdMembers && householdMembers.length > 0) {
        const selected = householdMembers.find((m) => String(m.user_id) === value);
        return (
          <Menu
            visible={userMenuVisible}
            onDismiss={() => setUserMenuVisible(false)}
            anchor={
              <TouchableRipple
                onPress={() => setUserMenuVisible(true)}
                style={[styles.userPickerAnchor, { borderColor: theme.colors.outline }]}
              >
                <View style={styles.userPickerRow}>
                  <Text
                    variant="bodyMedium"
                    style={selected ? undefined : { color: theme.colors.onSurfaceVariant }}
                  >
                    {selected ? memberDisplayName(selected) : 'Select a person'}
                  </Text>
                  <Icon source="menu-down" size={24} color={theme.colors.onSurfaceVariant} />
                </View>
              </TouchableRipple>
            }
          >
            {householdMembers.map((m) => (
              <Menu.Item
                key={m.user_id}
                title={memberDisplayName(m)}
                onPress={() => { setValue(String(m.user_id)); setUserMenuVisible(false); }}
              />
            ))}
          </Menu>
        );
      }

      // Members couldn't be loaded — degrade to a plain id input.
      return (
        <>
          <TextInput
            label={isSet ? 'New value' : 'Value'}
            value={value}
            onChangeText={setValue}
            mode="outlined"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="numeric"
            style={styles.input}
          />
          <HelperText type="info" visible>
            Enter a user id
          </HelperText>
        </>
      );
    }

    if (hasEnum) {
      return (
        <Menu
          visible={enumMenuVisible}
          onDismiss={() => setEnumMenuVisible(false)}
          anchor={
            <TextInput
              mode="outlined"
              value={value}
              label={isSet ? 'New value' : 'Value'}
              style={styles.input}
              right={<TextInput.Icon icon="menu-down" onPress={() => setEnumMenuVisible(true)} />}
              onFocus={() => setEnumMenuVisible(true)}
              editable={false}
              placeholder="Select..."
            />
          }
        >
          {enumValues.map((v) => (
            <Menu.Item
              key={v}
              title={v}
              onPress={() => { setValue(v); setEnumMenuVisible(false); }}
            />
          ))}
        </Menu>
      );
    }

    return (
      <TextInput
        label={isSet ? 'New value' : 'Value'}
        value={value}
        onChangeText={setValue}
        mode="outlined"
        secureTextEntry={isSecureField && !revealed}
        right={isSecureField ? (
          <TextInput.Icon
            icon={revealed ? 'eye-off-outline' : 'eye-outline'}
            onPress={() => setRevealed((r) => !r)}
            accessibilityLabel={revealed ? 'Hide value' : 'Show value'}
          />
        ) : undefined}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={valueType === 'int' ? 'numeric' : 'default'}
        style={styles.input}
        testID="secret-value-input"
        autoFocus
      />
    );
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface, marginBottom: keyboardLift }]}
      >
        <View ref={sheetRef} style={styles.sheetBody}>
        <View style={[styles.grabber, { backgroundColor: theme.colors.outlineVariant }]} />
        <Text variant="titleMedium" style={styles.title}>{title ?? secretKey}</Text>
        {!!description && (
          <Text variant="bodySmall" style={styles.description}>
            {description}
          </Text>
        )}

        {renderInput()}

        {!!savesTo && (
          <Text variant="bodySmall" style={styles.description} testID="secret-saves-to">
            {savesTo}
          </Text>
        )}
        {error && (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        )}
        <View style={styles.actions}>
          {isSet && (
            <Button onPress={handleDelete} disabled={saving} textColor={theme.colors.error}>
              Clear
            </Button>
          )}
          <View style={styles.spacer} />
          <Button onPress={onDismiss} disabled={saving}>
            Cancel
          </Button>
          <Button mode="contained" onPress={handleSave} disabled={saving} loading={saving}>
            Save
          </Button>
        </View>
        </View>
      </Modal>
    </Portal>
  );
};

const styles = StyleSheet.create({
  sheet: { marginTop: 'auto', borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  sheetBody: { padding: 16, paddingBottom: 28 },
  grabber: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  title: { fontWeight: '600', marginBottom: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  description: {
    opacity: 0.7,
    marginBottom: 16,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  input: {
    marginBottom: 8,
  },
  userPickerAnchor: {
    borderWidth: 1,
    borderRadius: 4,
    marginBottom: 8,
  },
  userPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  spacer: {
    flex: 1,
  },
});

export default SecretEditDialog;
