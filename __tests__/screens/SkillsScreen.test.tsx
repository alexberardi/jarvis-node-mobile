import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import SkillsScreen from '../../src/screens/Household/SkillsScreen';
import { lightTheme } from '../../src/theme';
import * as api from '../../src/api/skillsApi';
import { consumeChatDraft } from '../../src/navigation/deepLinks';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }) }));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ state: { activeHouseholdId: 'hh', accessToken: 'tok' } }) }));
jest.mock('../../src/api/skillsApi', () => ({
  listSkills: jest.fn(),
  updateSkill: jest.fn(),
  deleteSkill: jest.fn(),
  reviseSkill: jest.fn(),
  trySkill: jest.fn(),
}));

const skill = (over: Partial<api.Skill> = {}): api.Skill => ({
  id: 'sk_1', name: 'Weekly groceries', aliases: [], when_to_use: 'Ordering the weekly groceries',
  examples: ['do the groceries'], instructions: '1. Read the list.\n2. Order it.', missing: [],
  visibility: 'private', may_send: false, saved: true, owner_user_id: 1, mine: true, can_edit: true,
  created_at: '2026-12-22T10:00:00Z', updated_at: '2026-12-22T10:00:00Z', ...over,
});

let client: QueryClient;
afterEach(() => client?.clear());
const renderScreen = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <PaperProvider theme={lightTheme}>
      <QueryClientProvider client={client}><SkillsScreen /></QueryClientProvider>
    </PaperProvider>,
  );
};
const mocked = api as jest.Mocked<typeof api>;

beforeEach(() => {
  jest.clearAllMocks();
  mocked.listSkills.mockResolvedValue({
    skills: [skill(), skill({ id: 'sk_2', name: 'Bin night', mine: false, can_edit: false, visibility: 'household', owner_name: 'Carl' })],
    drafts: [skill({ id: 'sk_3', name: 'Plant watering', saved: false })],
  });
  mocked.updateSkill.mockResolvedValue(skill());
  mocked.trySkill.mockResolvedValue({ request: 'do the groceries', message: 'Trying it with “do the groceries”.' });
});

it('lists skills and drafts; shares, lets it send, tries and saves', async () => {
  const s = renderScreen();
  expect(await s.findByText('Weekly groceries')).toBeTruthy();
  expect(s.getByText('Yours')).toBeTruthy();
  expect(s.getByText('Shared with the family by Carl')).toBeTruthy();
  expect(s.getByText('Draft')).toBeTruthy();
  // The instructions, phrases and switches wait under each skill's Advanced fold.
  expect(s.queryByText('1. Read the list.\n2. Order it.')).toBeNull();
  expect(s.queryByTestId('skill-sk_1-share')).toBeNull();
  fireEvent.press(s.getByTestId('skill-sk_1-advanced'));
  expect(s.getByText('1. Read the list.\n2. Order it.')).toBeTruthy();
  // Someone else's shared skill can be tried but not changed.
  fireEvent.press(s.getByTestId('skill-sk_2-advanced'));
  expect(s.queryByTestId('skill-sk_2-edit')).toBeNull();
  expect(s.queryByTestId('skill-sk_2-share')).toBeNull();
  fireEvent(s.getByTestId('skill-sk_1-share'), 'valueChange', true);
  await waitFor(() => expect(mocked.updateSkill).toHaveBeenCalledWith('hh', 'sk_1', { visibility: 'household' }));
  await waitFor(() => expect(s.getByTestId('skill-sk_1-may-send').props.accessibilityState?.disabled).toBeFalsy());
  fireEvent(s.getByTestId('skill-sk_1-may-send'), 'valueChange', true);
  await waitFor(() => expect(mocked.updateSkill).toHaveBeenCalledWith('hh', 'sk_1', { may_send: true }));
  fireEvent.press(s.getByTestId('skill-sk_2-try'));
  expect(await s.findByText('Trying it with “do the groceries”.')).toBeTruthy();
  expect(mocked.trySkill).toHaveBeenCalledWith('hh', 'sk_2');
  fireEvent.press(s.getByTestId('skill-sk_3-save'));
  await waitFor(() => expect(mocked.updateSkill).toHaveBeenCalledWith('hh', 'sk_3', { saved: true }));
});

it('a draft that needs a missing tool can only be discarded', async () => {
  mocked.listSkills.mockResolvedValue({ skills: [], drafts: [skill({ id: 'sk_4', saved: false, missing: [{ what: 'an email connector', why: 'to read your inbox' }] })] });
  const s = renderScreen();
  expect(await s.findByTestId('skill-sk_4-missing')).toBeTruthy();
  expect(s.getByTestId('skill-sk_4-save').props.accessibilityState?.disabled).toBe(true);
  expect(s.getByTestId('skill-sk_4-try').props.accessibilityState?.disabled).toBe(true);
});

it('edits through Jarvis’s rewrite, then saves', async () => {
  mocked.reviseSkill.mockResolvedValue(skill({ instructions: '1. Read the list.\n2. Order it.\n3. Text me the total.' }));
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('skill-sk_1-edit'));
  fireEvent.changeText(s.getByTestId('skill-edit-ask'), 'also text me the total');
  fireEvent.press(s.getByTestId('skill-edit-rewrite'));
  await waitFor(() => expect(mocked.reviseSkill).toHaveBeenCalledWith('hh', 'sk_1', 'also text me the total'));
  await waitFor(() => expect(s.getByTestId('skill-edit-instructions').props.value).toContain('Text me the total'));
  fireEvent.press(s.getByTestId('skill-edit-save'));
  await waitFor(() => expect(mocked.updateSkill).toHaveBeenCalledWith('hh', 'sk_1', expect.objectContaining({
    instructions: '1. Read the list.\n2. Order it.\n3. Text me the total.', examples: ['do the groceries'],
  })));
});

it('deletes after confirming, and shows the empty state', async () => {
  mocked.listSkills.mockResolvedValueOnce({ skills: [skill()], drafts: [] }).mockResolvedValue({ skills: [], drafts: [] });
  mocked.deleteSkill.mockResolvedValue();
  const s = renderScreen();
  fireEvent.press(await s.findByTestId('skill-sk_1-delete'));
  fireEvent.press(s.getByTestId('skills-remove-confirm'));
  await waitFor(() => expect(mocked.deleteSkill).toHaveBeenCalledWith('hh', 'sk_1'));
  expect(await s.findByTestId('skills-empty')).toBeTruthy();
});

it('is "Things you’ve taught Jarvis", and its box drafts a new skill in chat', async () => {
  const s = renderScreen();
  await s.findByText('Weekly groceries');
  expect(s.getByText('Things you’ve taught Jarvis')).toBeTruthy();
  expect(s.getByText('Your own way of doing things. Jarvis uses them when they fit.')).toBeTruthy();
  fireEvent.changeText(s.getByTestId('skills-say-it-input'), 'my grocery list, sorted by aisle');
  fireEvent.press(s.getByTestId('skills-say-it-go'));
  expect(consumeChatDraft()).toBe('Make a skill: my grocery list, sorted by aisle');
  expect(mockNavigate).toHaveBeenCalledWith('Main', { screen: 'HomeTab', params: { screen: 'HomeRoot' } });
});
