import { render } from '@testing-library/react-native';
import React from 'react';

import { PaperWrapper } from '../testUtils';
import RecordEditScreen from '../../src/screens/CommandData/RecordEditScreen';

let mockParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../../src/api/commandDataApi', () => ({
  getSchema: jest.fn(async () => ({ mode: 'enabled', supports_create: true, fields: [{ name: 'time', type: 'string', label: 'Time' }] })),
  getRecord: jest.fn(async () => ({ record: { time: '06:30' }, schema: { mode: 'enabled', fields: [{ name: 'time', type: 'string', label: 'Time' }] } })),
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
