import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, Text, TextInput } from 'react-native-paper';

import { listRooms } from '../api/smartHomeApi';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * RoomPicker picks one of the household's rooms as chips. The current label stays a chip when it
 * is no room (a computer joins as "desktop"); with no rooms, or when they can't be loaded, it is a
 * plain text field.
 */
const RoomPicker: React.FC<{
  householdId: string;
  value: string;
  onChange: (room: string) => void;
  disabled?: boolean;
  testID?: string;
}> = ({ householdId, value, onChange, disabled, testID = 'room-picker' }) => {
  const [rooms, setRooms] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    setRooms(null);
    if (!householdId) return undefined;
    listRooms(householdId)
      .then((rs) => { if (live) setRooms(rs.map((r) => r.name)); })
      .catch(() => { if (live) setRooms([]); });
    return () => { live = false; };
  }, [householdId]);

  if (!rooms?.length) {
    return (
      <TextInput
        testID={testID}
        mode="outlined"
        dense
        label="Room"
        value={value}
        onChangeText={onChange}
        disabled={disabled}
        autoCapitalize="words"
        style={{ marginBottom: 12 }}
      />
    );
  }
  const options = rooms.some((r) => same(r, value)) || !value.trim() ? rooms : [value, ...rooms];
  return (
    <View style={{ marginBottom: 12 }}>
      <Text variant="labelLarge" style={{ marginBottom: 6 }}>Room</Text>
      <View style={styles.chips}>
        {options.map((r) => {
          const selected = same(r, value);
          return (
            <Chip
              key={r}
              testID={`${testID}-${r}`}
              selected={selected}
              showSelectedCheck
              disabled={disabled}
              onPress={() => onChange(r)}
              accessibilityState={{ selected, disabled }}
            >
              {r}
            </Chip>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export default RoomPicker;
