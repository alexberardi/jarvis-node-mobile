import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Card, Divider, Icon, List, Text, useTheme } from 'react-native-paper';
import Menu from '../../components/Menu';

import authApi from '../../api/authApi';
import { listNodes } from '../../api/nodeApi';
import { useAuth } from '../../auth/AuthContext';
import ChecklistCard from '../../components/ChecklistCard';
import YouAvatar from '../../components/YouAvatar';
import type { HouseholdSection, NodesStackParamList, RootStackParamList } from '../../navigation/types';
import { checklist, type ChecklistId } from '../../utils/checklist';

type Nav = NativeStackNavigationProp<NodesStackParamList & RootStackParamList>;

/** "Hide for now" on the checklist, kept per user as the web card keeps it. */
const CHECKLIST_HIDDEN_KEY = 'checklistHidden:';

interface Tile {
  key: string;
  icon: string;
  title: string;
  subtitle: string;
  onPress: () => void;
}

/** The Household tab: one home for everything that belongs to this household. */
const HouseholdHomeScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation<Nav>();
  const { state, switchHousehold } = useAuth();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [memberCount, setMemberCount] = useState<number | null>(null);
  const [nodes, setNodes] = useState<{ online: number; total: number } | null>(null);
  const [nodeKinds, setNodeKinds] = useState<(string | null | undefined)[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [checklistHidden, setChecklistHidden] = useState<boolean | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const household = state.households.find((h) => h.id === state.activeHouseholdId);
  const householdId = household?.id;

  const load = useCallback(async () => {
    if (!householdId) return;
    const [members, nodeList] = await Promise.all([
      authApi
        .get<unknown[]>(`/households/${householdId}/members`, {
          headers: { Authorization: `Bearer ${state.accessToken}` },
        })
        .then((r) => r.data.length)
        .catch(() => null),
      listNodes(householdId).catch(() => null),
    ]);
    setMemberCount(members);
    setNodes(nodeList ? { online: nodeList.filter((n) => n.online).length, total: nodeList.length } : null);
    // A failed load leaves its items not done, as the web card does.
    setNodeKinds(nodeList ? nodeList.map((n) => n.node_kind) : []);
    setLoaded(true);
  }, [householdId, state.accessToken]);

  const hiddenKey = CHECKLIST_HIDDEN_KEY + (state.user?.id ?? '');
  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(hiddenKey)
      .then((v) => !cancelled && setChecklistHidden(!!v))
      .catch(() => !cancelled && setChecklistHidden(false));
    return () => {
      cancelled = true;
    };
  }, [hiddenKey]);

  const hideChecklist = () => {
    setChecklistHidden(true);
    AsyncStorage.setItem(hiddenKey, '1').catch(() => {});
  };

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openSection = (section: HouseholdSection) => {
    if (household) {
      navigation.navigate('HouseholdEdit', { householdId: household.id, householdName: household.name, section });
    }
  };

  const list = household ? checklist({ householdName: household.name, nodeKinds, members: memberCount ?? 1 }) : null;
  // Wait for the first load and the hidden flag, so the card neither flashes nor shows a wrong count.
  const showChecklist = !!list && loaded && checklistHidden === false && list.done < list.total;
  const openChecklist = (id: ChecklistId) => {
    if (id === 'family') navigation.navigate('People');
    else if (id === 'inbox') navigation.navigate('ConnectPick');
    else if (id === 'speaker') navigation.navigate('Main', { screen: 'DevicesTab', params: { screen: 'AddDevice' } });
    else if (id === 'computer') navigation.navigate('AddComputer');
    else if (id === 'voice') navigation.navigate('VoiceProfile');
  };
  const firstName = (state.user?.display_name || state.user?.username || '').trim().split(' ')[0];

  const tiles: Tile[] = [
    { key: 'your-home', icon: 'home-heart', title: 'Your home', subtitle: 'Name, voice, house rules', onPress: () => navigation.navigate('YourHome') },
    {
      key: 'nodes',
      icon: 'access-point',
      title: 'Nodes',
      subtitle: nodes ? (nodes.total ? `${nodes.online} of ${nodes.total} online` : 'None yet') : 'Speakers and computers',
      onPress: () => navigation.navigate('NodeList'),
    },
    { key: 'credentials', icon: 'key-chain-variant', title: 'Credentials', subtitle: 'Sign-ins and API keys', onPress: () => navigation.navigate('Credentials') },
    { key: 'accounts', icon: 'account-key-outline', title: 'Accounts', subtitle: 'Google, Microsoft and Spotify sign-ins', onPress: () => navigation.navigate('Accounts') },
    { key: 'other-apps', icon: 'power-plug-outline', title: 'Use Jarvis in other apps', subtitle: 'Connectors, access tokens', onPress: () => navigation.navigate('OtherApps') },
    { key: 'skills', icon: 'star-four-points-outline', title: 'Skills', subtitle: 'Things you’ve taught Jarvis', onPress: () => navigation.navigate('Skills') },
    { key: 'checkin', icon: 'clock-check-outline', title: 'Check-in', subtitle: 'Hourly read, morning brief', onPress: () => navigation.navigate('Checkin') },
    { key: 'privacy', icon: 'shield-lock-outline', title: 'Privacy', subtitle: 'What Jarvis remembers and shares', onPress: () => navigation.navigate('Privacy') },
    { key: 'members', icon: 'account-group-outline', title: 'People', subtitle: memberCount != null ? `${memberCount} in this home` : 'Roles and invites', onPress: () => navigation.navigate('People') },
    // The person who set up Jarvis only, as on the web.
    ...(state.user?.is_superuser
      ? [{ key: 'updates', icon: 'update', title: 'Updates and health', subtitle: 'Is Jarvis working', onPress: () => navigation.navigate('UpdatesHealth') }]
      : []),
  ];

  const homeRows: { key: string; title: string; description: string; icon: string; onPress: () => void }[] = [
    { key: 'presence', title: 'Presence', description: 'Home/away, on this phone', icon: 'map-marker-radius-outline', onPress: () => openSection('presence') },
    { key: 'smart-home', title: 'Smart home', description: 'Primary node, Home Assistant', icon: 'home-automation', onPress: () => navigation.navigate('Settings', { view: 'smart_home' }) },
    { key: 'faces', title: 'Facial recognition', description: 'Members, guests, people you may know', icon: 'face-recognition', onPress: () => navigation.navigate('FacialRecognition') },
    { key: 'calls', title: 'Phone calls', description: 'Twilio, phonebook', icon: 'phone-outline', onPress: () => openSection('calls') },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={styles.header}>
        <Menu
          visible={switcherOpen}
          onDismiss={() => setSwitcherOpen(false)}
          anchor={
            <TouchableOpacity
              onPress={() => setSwitcherOpen(true)}
              style={styles.switcher}
              testID="household-switcher"
              accessibilityRole="button"
              accessibilityLabel="Switch household"
            >
              <Text variant="headlineMedium" style={styles.title} numberOfLines={1}>
                {household?.name ?? 'Household'}
              </Text>
              <Icon source="chevron-down" size={24} />
            </TouchableOpacity>
          }
        >
          {state.households.map((h) => (
            <Menu.Item
              key={h.id}
              testID={`household-switch-${h.id}`}
              leadingIcon={h.id === state.activeHouseholdId ? 'check' : 'home-outline'}
              title={h.name}
              onPress={() => {
                setSwitcherOpen(false);
                if (h.id !== state.activeHouseholdId) switchHousehold(h.id);
              }}
            />
          ))}
          <Divider />
          <Menu.Item
            testID="household-join-create"
            leadingIcon="plus"
            title="Join or create a household"
            onPress={() => {
              setSwitcherOpen(false);
              navigation.navigate('Settings', { view: 'households' });
            }}
          />
        </Menu>
        <YouAvatar testID="household-you-button" />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {!household ? (
          <Card style={styles.card}>
            <Card.Content>
              <Text variant="bodyMedium">You are not in a household yet.</Text>
              <List.Item
                title="Join or create a household"
                left={(props) => <List.Icon {...props} icon="plus" />}
                onPress={() => navigation.navigate('Settings', { view: 'households' })}
              />
            </Card.Content>
          </Card>
        ) : (
          <>
            {!!firstName && (
              <Text variant="titleLarge" style={styles.greeting} testID="household-greeting">
                {`Hi, ${firstName}`}
              </Text>
            )}
            {showChecklist && list && (
              <ChecklistCard items={list.items} done={list.done} total={list.total} onOpen={openChecklist} onHide={hideChecklist} />
            )}
            <View style={styles.tiles}>
              {/* Rows of two, each tile flex: 1, so widths are equal whatever the text. */}
              {Array.from({ length: Math.ceil(tiles.length / 2) }, (_, r) => (
              <View key={r} style={styles.tileRow}>
              {tiles.slice(r * 2, r * 2 + 2).map((t) => (
                <Card key={t.key} style={styles.tile} onPress={t.onPress} testID={`household-tile-${t.key}`}>
                  <Card.Content style={{ gap: 6 }}>
                    <Icon source={t.icon} size={26} color={theme.colors.primary} />
                    <Text variant="titleMedium">{t.title}</Text>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {t.subtitle}
                    </Text>
                  </Card.Content>
                </Card>
              ))}
              {tiles.length % 2 === 1 && r === Math.floor(tiles.length / 2) && <View style={styles.tile} />}
              </View>
              ))}
            </View>

            <Text variant="labelLarge" style={[styles.label, { color: theme.colors.onSurfaceVariant }]}>
              This home
            </Text>
            <Card style={styles.card}>
              <View>
              {homeRows.map((r, i) => (
                <React.Fragment key={r.key}>
                  {i > 0 && <Divider />}
                  <List.Item
                    testID={`household-home-row-${r.key}`}
                    title={r.title}
                    description={r.description}
                    left={(props) => <List.Icon {...props} icon={r.icon} />}
                    right={(props) => <List.Icon {...props} icon="chevron-right" />}
                    onPress={r.onPress}
                  />
                </React.Fragment>
              ))}
              </View>
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 60,
    paddingBottom: 8,
  },
  switcher: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 4 },
  title: { fontWeight: 'bold', flexShrink: 1 },
  content: { padding: 16, paddingBottom: 32 },
  greeting: { marginBottom: 12, marginLeft: 4 },
  tiles: { gap: 12 },
  tileRow: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1 },
  label: { marginTop: 24, marginBottom: 8, marginLeft: 4 },
  card: { marginBottom: 12 },
});

export default HouseholdHomeScreen;
