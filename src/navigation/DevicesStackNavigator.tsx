import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';

import AddDeviceScreen from '../screens/AddDevice/AddDeviceScreen';
import CameraAddScreen from '../screens/AddDevice/CameraAddScreen';
import SmartHomeRoomsScreen from '../screens/AddDevice/SmartHomeRoomsScreen';
import SmartHomeScreen from '../screens/AddDevice/SmartHomeScreen';
import SpeakerFoundScreen from '../screens/AddDevice/SpeakerFoundScreen';
import SpeakerRoomScreen from '../screens/AddDevice/SpeakerRoomScreen';
import DevicesScreen from '../screens/Devices/DevicesScreen';
import DeviceEditScreen from '../screens/Devices/DeviceEditScreen';
import ExternalDeviceDetailScreen from '../screens/Devices/ExternalDeviceDetailScreen';
import CameraViewScreen from '../screens/Devices/CameraViewScreen';
import CameraAreasScreen from '../screens/Devices/CameraAreasScreen';
import RoomDetailScreen from '../screens/Devices/RoomDetailScreen';
import RoomManagementScreen from '../screens/Devices/RoomManagementScreen';
import SpeakerScreen from '../screens/Devices/SpeakerScreen';
import AddComputerScreen from '../screens/Nodes/AddComputerScreen';
import IntegrationAuthScreen from '../screens/Settings/IntegrationAuthScreen';
import DeviceDiscoveryScreen from '../screens/SmartHome/DeviceDiscoveryScreen';
import ProvisioningNavigator from './ProvisioningNavigator';
import { DevicesStackParamList } from './types';

const Stack = createNativeStackNavigator<DevicesStackParamList>();

const DevicesStackNavigator = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="DevicesList" component={DevicesScreen} />
      <Stack.Screen name="AddDevice" component={AddDeviceScreen} />
      <Stack.Screen name="SpeakerFound" component={SpeakerFoundScreen} />
      <Stack.Screen name="SpeakerRoom" component={SpeakerRoomScreen} />
      <Stack.Screen name="SmartHome" component={SmartHomeScreen} />
      <Stack.Screen name="SmartHomeRooms" component={SmartHomeRoomsScreen} />
      <Stack.Screen name="CameraAdd" component={CameraAddScreen} />
      <Stack.Screen name="AddNode" component={ProvisioningNavigator} />
      <Stack.Screen name="AddComputer" component={AddComputerScreen} />
      <Stack.Screen name="IntegrationAuth" component={IntegrationAuthScreen} />
      <Stack.Screen name="DeviceEdit" component={DeviceEditScreen} />
      <Stack.Screen name="ExternalDeviceDetail" component={ExternalDeviceDetailScreen} />
      <Stack.Screen name="CameraView" component={CameraViewScreen} />
      <Stack.Screen name="CameraAreas" component={CameraAreasScreen} />
      <Stack.Screen name="RoomManagement" component={RoomManagementScreen} />
      <Stack.Screen name="RoomDetail" component={RoomDetailScreen} />
      <Stack.Screen name="DeviceDiscovery" component={DeviceDiscoveryScreen} />
      <Stack.Screen name="Speaker" component={SpeakerScreen} />
    </Stack.Navigator>
  );
};

export default DevicesStackNavigator;
