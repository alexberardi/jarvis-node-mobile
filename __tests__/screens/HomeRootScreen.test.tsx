import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import HomeRootScreen from '../../src/screens/Home/HomeRootScreen';
import { resetHomePreferenceForTests, setHomeOpensTo } from '../../src/hooks/useHomePreference';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../../src/screens/Home/HomeScreen', () => {
  const { Pressable, Text: T } = require('react-native');
  return ({ onBack }: { onBack?: () => void }) => (
    <Pressable testID="chat" onPress={onBack}>
      <T>{onBack ? 'chat with back' : 'chat'}</T>
    </Pressable>
  );
});
jest.mock('../../src/screens/Home/BoardsScreen', () => {
  const { Pressable, Text: T } = require('react-native');
  return ({ onOpenChat, visible }: { onOpenChat: () => void; visible: boolean }) => (
    <Pressable testID="boards" onPress={onOpenChat}>
      <T>{visible ? 'boards visible' : 'boards hidden'}</T>
    </Pressable>
  );
});

beforeEach(async () => {
  resetHomePreferenceForTests();
  await AsyncStorage.clear();
});

it('opens to chat by default, with no boards behind it', async () => {
  const { findByText, queryByTestId } = render(<HomeRootScreen />);
  await findByText('chat');
  expect(queryByTestId('boards')).toBeNull();
});

it('opens to boards when this device chose Boards; the robot shows the chat and back returns', async () => {
  await AsyncStorage.setItem('@jarvis/home_opens_to', 'boards');
  const { findByText, getByTestId, getByText } = render(<HomeRootScreen />);
  await findByText('boards visible');
  fireEvent.press(getByTestId('boards'));
  expect(getByText('boards hidden', { includeHiddenElements: true })).toBeTruthy();
  expect(getByText('chat with back')).toBeTruthy();
  fireEvent.press(getByTestId('chat'));
  expect(getByText('boards visible')).toBeTruthy();
});

it('follows the preference the moment Settings changes it', async () => {
  const { findByText } = render(<HomeRootScreen />);
  await findByText('chat');
  await act(() => setHomeOpensTo('boards'));
  await findByText('boards visible');
  expect(await AsyncStorage.getItem('@jarvis/home_opens_to')).toBe('boards');
});


it('a quick-open link shows the chat even when Home opens to Boards', async () => {
  const { setPendingIntent } = require('../../src/navigation/deepLinks');
  await AsyncStorage.setItem('@jarvis/home_opens_to', 'boards');
  const { findByText, getByText } = render(<HomeRootScreen />);
  await findByText('boards visible');
  act(() => setPendingIntent('chat'));
  expect(getByText('chat with back')).toBeTruthy();
  expect(getByText('boards hidden', { includeHiddenElements: true })).toBeTruthy();
});
