import { CommonActions } from '@react-navigation/native';
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';

import MiniPlayer from '../components/NowPlaying/MiniPlayer';
import DevicesStackNavigator from './DevicesStackNavigator';
import HouseholdStackNavigator from './NodesStackNavigator';
import RoutinesStackNavigator from './RoutinesStackNavigator';
import StoreStackNavigator from './StoreStackNavigator';
import HomeStackNavigator from './HomeStackNavigator';
import { MainTabParamList } from './types';
import { useThemePreference } from '../theme/ThemeProvider';

const Tab = createBottomTabNavigator<MainTabParamList>();

type TabState = { index: number; routes: { state?: { index?: number } }[] };

/** The mini-player sits on each tab's first screen only, never on a drill-in (P11). */
export const onFirstScreen = (s: TabState): boolean => (s.routes[s.index]?.state?.index ?? 0) === 0;

const MainTabNavigator = () => {
  const { paperTheme } = useThemePreference();

  return (
    <Tab.Navigator
      tabBar={(props) => (
        <>
          {onFirstScreen(props.state) && <MiniPlayer />}
          <BottomTabBar {...props} />
        </>
      )}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: paperTheme.colors.primary,
        tabBarInactiveTintColor: paperTheme.colors.onSurfaceVariant,
        tabBarStyle: {
          borderTopWidth: 1,
          borderTopColor: paperTheme.colors.outlineVariant,
        },
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeStackNavigator}
        options={{
          tabBarLabel: 'Home',
          tabBarButtonTestID: 'tab-home',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="view-dashboard-outline" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="DevicesTab"
        component={DevicesStackNavigator}
        options={{
          tabBarLabel: 'Devices',
          tabBarButtonTestID: 'tab-devices',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="devices" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="StoreTab"
        component={StoreStackNavigator}
        options={{
          tabBarLabel: 'Pantry',
          tabBarButtonTestID: 'tab-pantry',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="package-variant-closed" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="RoutinesTab"
        component={RoutinesStackNavigator}
        options={{
          tabBarLabel: 'Routines',
          tabBarButtonTestID: 'tab-routines',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="playlist-play" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="HouseholdTab"
        component={HouseholdStackNavigator}
        options={{
          tabBarLabel: 'Household',
          tabBarButtonTestID: 'tab-household',
          tabBarIcon: ({ color, size }) => (
            <MaterialCommunityIcons name="home-account" color={color} size={size} />
          ),
        }}
        listeners={({ navigation }) => ({
          // Tapping the Household tab icon while already on this tab should
          // pop back to its home. React Navigation's default popToTop
          // doesn't traverse into nested navigators, so when the user
          // ends up inside AddNode's ProvisioningNavigator (e.g. on the
          // post-provisioning Success screen) the tab tap stays put.
          // Navigating to ``HouseholdHome`` directly pops both AddNode and
          // its nested ProvisioningNavigator off in one go.
          tabPress: (e) => {
            const state = navigation.getState();
            const tabRoute = state.routes.find((r) => r.name === 'HouseholdTab');
            const isFocused = state.routes[state.index]?.name === 'HouseholdTab';
            const drilledIn =
              !!tabRoute?.state && (tabRoute.state.index ?? 0) > 0;
            if (isFocused && drilledIn) {
              e.preventDefault();
              navigation.dispatch(
                CommonActions.navigate({
                  name: 'HouseholdTab',
                  params: { screen: 'HouseholdHome' },
                }),
              );
            }
          },
        })}
      />
    </Tab.Navigator>
  );
};

export default MainTabNavigator;
