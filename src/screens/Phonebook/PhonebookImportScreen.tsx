import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Contacts from 'expo-contacts';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Button,
  Checkbox,
  List,
  Searchbar,
  Text,
  useTheme,
} from 'react-native-paper';

import {
  createPhoneContact,
  fieldRejection,
  listPhoneContacts,
  PhoneContact,
} from '../../api/phoneContactsApi';
import { useAuth } from '../../auth/AuthContext';
import type { PhonebookStackParamList } from '../../navigation/types';
import {
  AddressBookRow,
  addressBookRows,
  importNames,
  sameNumber,
} from '../../utils/phoneContacts';

type Props = NativeStackScreenProps<PhonebookStackParamList, 'PhonebookImport'>;

/**
 * "Import from your contacts": pick people from the phone's address book and
 * save them to the phonebook. The list screen asks for the permission before
 * opening this, so it is already granted here. Only the picked contacts leave
 * the phone.
 */
const PhonebookImportScreen = ({ navigation }: Props) => {
  const theme = useTheme();
  const { state: authState } = useAuth();
  const householdId = authState.activeHouseholdId;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<AddressBookRow[]>([]);
  const [existing, setExisting] = useState<PhoneContact[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [book, saved] = await Promise.all([
          Contacts.getContactsAsync({
            fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
            sort: Contacts.SortTypes.FirstName,
          }),
          householdId ? listPhoneContacts(householdId) : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setRows(addressBookRows(book.data));
        setExisting(saved);
      } catch {
        if (!cancelled) setError('Could not read your contacts');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  const alreadyAdded = (row: AddressBookRow) =>
    existing.some((c) => sameNumber(c.number, row.number));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.name.toLowerCase().includes(q) || r.number.includes(q),
    );
  }, [rows, query]);

  const toggle = (row: AddressBookRow) => {
    if (alreadyAdded(row)) return;
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  };

  const handleSave = async () => {
    if (!householdId || picked.size === 0) return;
    setSaving(true);
    const chosen = rows.filter((r) => picked.has(r.key));
    const names = importNames(chosen);
    let added = 0;
    const failed: string[] = [];
    // One at a time, so one refused number doesn't stop the rest.
    for (let i = 0; i < chosen.length; i++) {
      try {
        await createPhoneContact(householdId, { name: names[i], number: chosen[i].number });
        added++;
      } catch (e) {
        const reason = fieldRejection(e)?.message ?? 'something went wrong';
        failed.push(`${names[i]} (${reason})`);
      }
    }
    setSaving(false);
    const parts = added > 0 ? [`Added ${added}.`] : [];
    if (failed.length > 0) {
      parts.push(`${failed.length} couldn’t be added: ${failed.join(', ')}`);
    }
    Alert.alert(added > 0 ? 'Contacts added' : 'Nothing was added', parts.join(' '));
    navigation.goBack();
  };

  const renderItem = ({ item }: { item: AddressBookRow }) => {
    const added = alreadyAdded(item);
    const description = added
      ? 'Already in your phonebook'
      : item.label
        ? `${item.label} · ${item.number}`
        : item.number;
    return (
      <List.Item
        testID={`import-row-${item.key}`}
        title={item.name}
        description={description}
        disabled={added}
        style={added && styles.addedRow}
        onPress={() => toggle(item)}
        left={() => (
          <Checkbox
            testID={`import-check-${item.key}`}
            status={added || picked.has(item.key) ? 'checked' : 'unchecked'}
            disabled={added}
            onPress={() => toggle(item)}
          />
        )}
      />
    );
  };

  let body: React.ReactNode;
  if (loading) {
    body = (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  } else if (error || rows.length === 0) {
    body = (
      <View style={styles.center}>
        <Text
          variant="bodyLarge"
          style={{
            color: error ? theme.colors.error : theme.colors.onSurfaceVariant,
            textAlign: 'center',
          }}
        >
          {error || 'None of your contacts has a phone number.'}
        </Text>
      </View>
    );
  } else {
    body = (
      <>
        <Text
          testID="import-shared-note"
          variant="bodyMedium"
          style={[styles.note, { color: theme.colors.onSurfaceVariant }]}
        >
          Contacts you add are shared with everyone in your household.
        </Text>
        <Searchbar
          testID="import-search"
          placeholder="Search your contacts"
          value={query}
          onChangeText={setQuery}
          style={styles.search}
        />
        <FlatList
          data={visible}
          keyExtractor={(r) => r.key}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
        />
      </>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Appbar.Header mode="small">
        <Appbar.BackAction onPress={() => navigation.goBack()} />
        <Appbar.Content title="Import from your contacts" />
      </Appbar.Header>

      {body}

      <View style={styles.actions}>
        <Button
          testID="import-save"
          mode="contained"
          onPress={handleSave}
          loading={saving}
          disabled={saving || picked.size === 0}
        >
          {picked.size > 0 ? `Add ${picked.size}` : 'Pick who to add'}
        </Button>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  note: { marginHorizontal: 16, marginTop: 8 },
  search: { marginHorizontal: 16, marginVertical: 8 },
  addedRow: { opacity: 0.6 },
  actions: { padding: 16 },
});

export default PhonebookImportScreen;
