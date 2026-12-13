import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';

import CameraAreasScreen from '../screens/Devices/CameraAreasScreen';
import CameraViewScreen from '../screens/Devices/CameraViewScreen';
import DeviceEditScreen from '../screens/Devices/DeviceEditScreen';
import HomeRootScreen from '../screens/Home/HomeRootScreen';
import { HomeStackParamList } from './types';

const Stack = createNativeStackNavigator<HomeStackParamList>();

/** Home, plus the device screens a tile opens, so Back returns to Home. */
const HomeStackNavigator = () => (
  <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="HomeRoot" component={HomeRootScreen} />
    <Stack.Screen name="DeviceEdit" component={DeviceEditScreen as React.ComponentType<any>} />
    <Stack.Screen name="CameraView" component={CameraViewScreen as React.ComponentType<any>} />
    <Stack.Screen name="CameraAreas" component={CameraAreasScreen as React.ComponentType<any>} />
  </Stack.Navigator>
);

export default HomeStackNavigator;
