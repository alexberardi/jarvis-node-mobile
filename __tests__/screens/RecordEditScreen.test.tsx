import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Switch } from 'react-native';

import { PaperWrapper } from '../testUtils';
import RecordEditScreen from '../../src/screens/CommandData/RecordEditScreen';

let mockParams: Record<string, unknown> = {};
const mockFields = [
  { name: 'time', type: 'string', label: 'Time' },
  { name: 'then_briefing', type: 'bool', label: 'Then the morning briefing' },
];
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../../src/api/commandDataApi', () => ({
  getSchema: jest.fn(async () => ({ mode: 'enabled', supports_create: true, fields: mockFields })),
  getRecord: jest.fn(async () => ({ record: { time: '06:30' }, schema: { mode: 'enabled', fields: mockFields } })),
  createRecord: jest.fn(),
  updateRecord: jest.fn(),
}));

const renderScreen = () => render(<PaperWrapper><RecordEditScreen /></PaperWrapper>);

it('uses the title the board passes', async () => {
  mockParams = { nodeId: 'n1', commandName: 'alarm', title: 'New alarm' };
  const s = renderScreen();
  expect(await s.findByText('New alarm')).toBeTruthy();
});

it('falls back to the generic title', async () => {
  mockParams = { nodeId: 'n1', commandName: 'alarm', recordKey: 'a1' };
  const s = renderScreen();
  expect(await s.findByText('Edit Record')).toBeTruthy();
});

const api = jest.requireMock('../../src/api/commandDataApi');

it('edit: turning on Then the morning briefing saves then_briefing', async () => {
  mockParams = { nodeId: 'n1', commandName: 'alarm', recordKey: 'a1' };
  const s = renderScreen();
  await s.findByText('Then the morning briefing');
  fireEvent(s.UNSAFE_getByType(Switch), 'valueChange', true);
  fireEvent.press(s.getByText('Save'));
  await waitFor(() => expect(api.updateRecord).toHaveBeenCalledWith('n1', 'alarm', 'a1', { then_briefing: true }));
});

it('create: turning on Then the morning briefing adds it with then_briefing', async () => {
  mockParams = { nodeId: 'n1', commandName: 'alarm', title: 'New alarm' };
  const s = renderScreen();
  await s.findByText('Then the morning briefing');
  fireEvent(s.UNSAFE_getByType(Switch), 'valueChange', true);
  fireEvent.press(s.getByText('Add'));
  await waitFor(() =>
    expect(api.createRecord).toHaveBeenCalledWith('n1', 'alarm', expect.objectContaining({ then_briefing: true })),
  );
});
