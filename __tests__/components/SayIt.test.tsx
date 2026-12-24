import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native-paper';

import { PaperWrapper } from '../testUtils';
import { Advanced, SayItBox } from '../../src/components/SayIt';
import { consumeChatDraft, consumePendingIntent } from '../../src/navigation/deepLinks';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  consumeChatDraft();
  consumePendingIntent();
});

const box = () =>
  render(
    <PaperWrapper>
      <SayItBox testID="say" label="Describe a routine" action="Make it" lead="Make a routine: " hint="Jarvis turns this into steps." example="When I say good night, lock up" />
    </PaperWrapper>,
  );

it('SayItBox is disabled while empty, then drafts lead + text in chat and opens it', () => {
  const s = box();
  expect(s.getByText('Jarvis turns this into steps.')).toBeTruthy();
  expect(s.getByText('Or just say it: “When I say good night, lock up”')).toBeTruthy();
  const go = s.getByTestId('say-go');
  expect(go.props.accessibilityState?.disabled).toBe(true);
  fireEvent.press(go);
  expect(mockNavigate).not.toHaveBeenCalled();

  fireEvent.changeText(s.getByTestId('say-input'), '   ');
  expect(s.getByTestId('say-go').props.accessibilityState?.disabled).toBe(true);

  fireEvent.changeText(s.getByTestId('say-input'), '  morning lights  ');
  fireEvent.press(s.getByTestId('say-go'));
  expect(consumeChatDraft()).toBe('Make a routine: morning lights');
  expect(consumePendingIntent()).toBe('chat');
  expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
});

it('Advanced starts closed and opens on tap', () => {
  const s = render(
    <PaperWrapper>
      <Advanced testID="adv" summary="Step editor and raw steps">
        <Text>inside</Text>
      </Advanced>
    </PaperWrapper>,
  );
  expect(s.getByText('Advanced · Step editor and raw steps')).toBeTruthy();
  expect(s.queryByText('inside')).toBeNull();
  fireEvent.press(s.getByTestId('adv'));
  expect(s.getByText('inside')).toBeTruthy();
  fireEvent.press(s.getByTestId('adv'));
  expect(s.queryByText('inside')).toBeNull();
});

it('Advanced opens when told to, also after it mounted', () => {
  const ui = (open: boolean) => (
    <PaperWrapper>
      <Advanced testID="adv" summary="s" open={open}>
        <Text>inside</Text>
      </Advanced>
    </PaperWrapper>
  );
  const s = render(ui(false));
  expect(s.queryByText('inside')).toBeNull();
  s.rerender(ui(true));
  expect(s.getByText('inside')).toBeTruthy();
});
