import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, View, StyleSheet } from 'react-native';
import React from 'react';

import { useAuth } from '../auth/AuthContext';
import ForcePasswordChangeScreen from '../screens/Auth/ForcePasswordChangeScreen';
import AuthNavigator from './AuthNavigator';
import CommandDataStackNavigator from './CommandDataStackNavigator';
import InboxStackNavigator from './InboxStackNavigator';
import MainTabNavigator from './MainTabNavigator';
import MemoriesStackNavigator from './MemoriesStackNavigator';
import CallContextStackNavigator from './CallContextStackNavigator';
import PhonebookStackNavigator from './PhonebookStackNavigator';
import SmartHomeSetupNavigator from './SmartHomeSetupNavigator';
import NowPlayingScreen from '../screens/NowPlaying/NowPlayingScreen';
import TasksScreen from '../screens/Tasks/TasksScreen';
import ErrandsScreen from '../screens/Errands/ErrandsScreen';
import ChatHistoryScreen from '../screens/Chat/ChatHistoryScreen';
import ConversationScreen from '../screens/Chat/ConversationScreen';
import AlarmsScreen from '../screens/Alarms/AlarmsScreen';
import HouseholdEditScreen from '../screens/Settings/HouseholdEditScreen';
import AccountsScreen from '../screens/Settings/AccountsScreen';
import AddonSetupScreen from '../screens/Addons/AddonSetupScreen';
import { ConnectAccountScreen, ConnectAppleScreen, ConnectOtherScreen, ConnectPickScreen } from '../screens/Connect/ConnectScreens';
import PrivacyScreen from '../screens/Settings/PrivacyScreen';
import UpdatesHealthScreen from '../screens/Settings/UpdatesHealthScreen';
import YourHomeScreen from '../screens/Settings/YourHomeScreen';
import SettingsScreen from '../screens/Settings/SettingsScreen';
import VoiceProfileScreen from '../screens/Settings/VoiceProfileScreen';
import { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

const RootNavigator = () => {
  const {
    state: { isAuthenticated, isLoading, mustChangePassword },
  } = useAuth();

  if (isLoading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <AuthNavigator />;
  }

  // Temp-password session: the whole app tree is swapped out (same pattern as
  // the auth gate above), so there's no back-button escape until a real
  // password is set or the user logs out.
  if (mustChangePassword) {
    return <ForcePasswordChangeScreen />;
  }

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Main" component={MainTabNavigator} />
      <Stack.Screen
        name="Inbox"
        component={InboxStackNavigator}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen name="HouseholdEdit" component={HouseholdEditScreen} />
      <Stack.Screen name="VoiceProfile" component={VoiceProfileScreen} />
      <Stack.Screen
        name="SmartHomeSetup"
        component={SmartHomeSetupNavigator}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen name="CommandData" component={CommandDataStackNavigator} />
      <Stack.Screen
        name="Memories"
        component={MemoriesStackNavigator}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="Phonebook"
        component={PhonebookStackNavigator}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="CallContext"
        component={CallContextStackNavigator}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="NowPlaying"
        component={NowPlayingScreen}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen name="Tasks" component={TasksScreen} />
      <Stack.Screen name="Privacy" component={PrivacyScreen} />
      <Stack.Screen name="YourHome" component={YourHomeScreen} />
      <Stack.Screen name="UpdatesHealth" component={UpdatesHealthScreen} />
      <Stack.Screen name="Accounts" component={AccountsScreen} />
      <Stack.Screen name="AddonSetup" component={AddonSetupScreen} />
      <Stack.Screen name="ConnectPick" component={ConnectPickScreen} />
      <Stack.Screen name="ConnectAccount" component={ConnectAccountScreen} />
      <Stack.Screen name="ConnectApple" component={ConnectAppleScreen} />
      <Stack.Screen name="ConnectOther" component={ConnectOtherScreen} />
      <Stack.Screen name="Errands" component={ErrandsScreen} />
      <Stack.Screen name="ChatHistory" component={ChatHistoryScreen} />
      <Stack.Screen name="Conversation" component={ConversationScreen} />
      <Stack.Screen name="Alarms" component={AlarmsScreen} />
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default RootNavigator;
