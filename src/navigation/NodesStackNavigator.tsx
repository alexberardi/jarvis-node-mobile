import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useCallback } from 'react';

import AddComputerScreen from '../screens/Nodes/AddComputerScreen';
import FastPathInspectScreen from '../screens/Nodes/FastPathInspectScreen';
import CredentialDetailScreen from '../screens/Household/CredentialDetailScreen';
import CheckinScreen from '../screens/Household/CheckinScreen';
import OtherAppsScreen from '../screens/Household/OtherAppsScreen';
import PeopleScreen from '../screens/Household/PeopleScreen';
import SkillsScreen from '../screens/Household/SkillsScreen';
import CredentialsScreen from '../screens/Household/CredentialsScreen';
import FacialRecognitionScreen from '../screens/Household/FacialRecognitionScreen';
import HouseholdHomeScreen from '../screens/Household/HouseholdHomeScreen';
import ImportKeyScreen from '../screens/ImportKey/ImportKeyScreen';
import NodeDetailScreen from '../screens/Nodes/NodeDetailScreen';
import NodeFixScreen from '../screens/Nodes/NodeFixScreen';
import NodeForgeTestScreen from '../screens/Nodes/NodeForgeTestScreen';
import NodeListScreen from '../screens/Nodes/NodeListScreen';
import NodeSettingsScreen from '../screens/Nodes/NodeSettingsScreen';
import { NodeHardwareScreen, NodePackagesScreen } from '../screens/Nodes/NodeSubScreens';
import IntegrationAuthScreen from '../screens/Settings/IntegrationAuthScreen';
import ProvisioningNavigator from './ProvisioningNavigator';
import { NodesStackParamList } from './types';

const Stack = createNativeStackNavigator<NodesStackParamList>();

const ImportKeyWrapper = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<NodesStackParamList>>();
  const handleDone = useCallback(() => navigation.goBack(), [navigation]);
  return <ImportKeyScreen onComplete={handleDone} onCancel={handleDone} />;
};

const NodesStackNavigator = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="HouseholdHome" component={HouseholdHomeScreen} />
      <Stack.Screen name="NodeList" component={NodeListScreen} />
      <Stack.Screen name="Credentials" component={CredentialsScreen} />
      <Stack.Screen name="CredentialDetail" component={CredentialDetailScreen} />
      {/* Use Jarvis in other apps; Connectors and AccessTokens are its older names. */}
      <Stack.Screen name="OtherApps" component={OtherAppsScreen} />
      <Stack.Screen name="Connectors" component={OtherAppsScreen} />
      <Stack.Screen name="AccessTokens" component={OtherAppsScreen} />
      <Stack.Screen name="People" component={PeopleScreen} />
      <Stack.Screen name="Skills" component={SkillsScreen} />
      <Stack.Screen name="Checkin" component={CheckinScreen} />
      <Stack.Screen name="FacialRecognition" component={FacialRecognitionScreen} />
      <Stack.Screen name="AddNode" component={ProvisioningNavigator} />
      <Stack.Screen name="AddComputer" component={AddComputerScreen} />
      <Stack.Screen name="NodeDetail" component={NodeDetailScreen} />
      <Stack.Screen name="NodeFix" component={NodeFixScreen} />
      <Stack.Screen name="NodeSettings" component={NodeSettingsScreen} />
      <Stack.Screen name="NodeHardware" component={NodeHardwareScreen} />
      <Stack.Screen name="NodePackages" component={NodePackagesScreen} />
      <Stack.Screen name="NodeForgeTest" component={NodeForgeTestScreen} />
      <Stack.Screen name="ImportKey" component={ImportKeyWrapper} />
      <Stack.Screen name="IntegrationAuth" component={IntegrationAuthScreen} />
      <Stack.Screen name="FastPathInspect" component={FastPathInspectScreen} />
    </Stack.Navigator>
  );
};

export default NodesStackNavigator;
