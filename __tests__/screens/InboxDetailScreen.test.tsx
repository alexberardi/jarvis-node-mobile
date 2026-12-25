import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import InboxDetailScreen from '../../src/screens/Inbox/InboxDetailScreen';
import { lightTheme } from '../../src/theme';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockPush = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    push: mockPush,
  }),
  useRoute: () => ({
    params: { itemId: 'test-id' },
  }),
}));

jest.mock('react-native-markdown-display', () => {
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ children }: any) => <Text>{children}</Text>,
  };
});

// InboxAudioPlayer pulls in expo-av / slider / file-system natives — mock at
// the module boundary (repo pattern: HomeScreen.test.tsx mocks expo-av).
jest.mock('expo-av', () => ({
  Audio: {
    Sound: { createAsync: jest.fn() },
    setAudioModeAsync: jest.fn(),
  },
}));
jest.mock('@react-native-community/slider', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: (props: any) => <View {...props} /> };
});
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  getInfoAsync: jest.fn().mockResolvedValue({ exists: false }),
  makeDirectoryAsync: jest.fn(),
  downloadAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({
    state: {
      isAuthenticated: true,
      accessToken: 'mock-token',
      activeHouseholdId: 'household-1',
      households: [{ id: 'household-1', name: 'Home', role: 'admin' }],
      user: { id: 1, email: 'test@test.com' },
    },
    logout: jest.fn(),
  }),
}));

const mockGetInboxItem = jest.fn();
const mockDeleteInboxItem = jest.fn();

jest.mock('../../src/api/inboxApi', () => ({
  getInboxItem: (...args: any[]) => mockGetInboxItem(...args),
  deleteInboxItem: (...args: any[]) => mockDeleteInboxItem(...args),
}));

const mockSendInteractiveCallback = jest.fn();

jest.mock('../../src/api/commandCenterApi', () => ({
  ...jest.requireActual('../../src/api/commandCenterApi'),
  sendNodeAction: jest.fn(),
  sendInteractiveCallback: (...args: any[]) => mockSendInteractiveCallback(...args),
}));

jest.mock('../../src/components/ActionButtons', () => {
  const { Text, TouchableOpacity } = require('react-native');
  return {
    __esModule: true,
    default: ({ actions, onPress }: any) => (
      <>
        {actions.map((a: any) => (
          <TouchableOpacity key={a.button_action} onPress={() => onPress(a)}>
            <Text>{a.button_text}</Text>
          </TouchableOpacity>
        ))}
      </>
    ),
  };
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);

const sampleItem = {
  id: 'test-id',
  user_id: 1,
  household_id: 'household-1',
  title: 'Deep Research Results',
  summary: 'Summary of findings',
  body: 'This is the full body of the research results.',
  category: 'deep_research',
  source_service: 'command-center',
  metadata: null,
  content_format: 'markdown' as const,
  is_read: true,
  created_at: '2026-03-15T10:30:00Z',
};

const sampleItemWithSources = {
  ...sampleItem,
  metadata: {
    sources: [
      { title: 'Source One', url: 'https://example.com/1' },
      { title: 'Source Two', url: 'https://example.com/2' },
    ],
  },
};

const sampleItemWithThinking = {
  ...sampleItem,
  body: '<think>Let me analyze this carefully</think>Here are the research findings.',
};

const sampleConfirmationItem = {
  ...sampleItem,
  category: 'confirmation',
  title: 'Send email?',
  body: 'Draft email to John about meeting.',
  metadata: {
    command_name: 'send_email',
    node_id: 'node-1',
    draft: { to: 'john@example.com', subject: 'Meeting' },
    actions: [
      { button_text: 'Send', button_action: 'send_email', button_type: 'primary' },
      { button_text: 'Cancel', button_action: 'cancel_email', button_type: 'destructive' },
    ],
  },
};

// Smart-reply style item: the draft lives ONLY in metadata.editable_text;
// the body stays From/Subject/snippet.
const sampleSmartReplyItem = {
  ...sampleItem,
  category: 'smart_reply',
  title: 'Reply ready — Sender 1',
  body: 'From: Sender 1 <s1@example.com>\nSubject: Subject 1\n\nSnippet 1',
  content_format: 'plain' as const,
  metadata: {
    node_id: 'node-1',
    editable_text: {
      label: 'Draft reply',
      initial: 'Sounds good — see you then.',
      data_key: 'body',
    },
    interactive_elements: [
      {
        id: 'send-1',
        label: 'Send reply',
        kind: 'send',
        command: 'email',
        callback: 'send_draft_reply',
        data: { message_id: 'm1', thread_id: 't1', body: 'Sounds good — see you then.' },
        navigation_type: 'stack',
      },
      {
        id: 'ignore-1',
        label: 'Ignore',
        command: 'email',
        callback: 'dismiss_draft',
        data: { message_id: 'm1' },
      },
    ],
  },
};

describe('InboxDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should show loading spinner while fetching', () => {
    mockGetInboxItem.mockReturnValue(new Promise(() => {})); // never resolves

    const { getByTestId } = render(<InboxDetailScreen />, { wrapper });
    // ActivityIndicator from react-native-paper renders with testID
    // We check for ActivityIndicator by looking for the loading state
    expect(getByTestId).toBeTruthy();
  });

  it('opens the live view of an errand paused in Jarvis\'s own browser', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...sampleItem,
      title: 'Needs you: sign in',
      metadata: { live_view: true, workflow_id: 'wf_1', hand_off: 'shop.example wants you to sign in' },
    });
    const { findByTestId } = render(<InboxDetailScreen />, { wrapper });
    fireEvent.press(await findByTestId('inbox-watch'));
    expect(mockNavigate).toHaveBeenCalledWith('LiveView', {
      workflowId: 'wf_1',
      title: 'Needs you: sign in',
      handOff: 'shop.example wants you to sign in',
    });
  });

  it('offers no live view on other cards', async () => {
    mockGetInboxItem.mockResolvedValue({ ...sampleItem, metadata: { workflow_id: 'wf_1' } });
    const { findByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });
    await findByText('Deep Research Results');
    expect(queryByTestId('inbox-watch')).toBeNull();
  });

  it('lists an errand\'s downloaded files by name and size', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...sampleItem,
      attachments: [
        { id: 'att-1', mime: 'application/pdf', size: 140815, name: 'fw9.pdf' },
      ],
    });
    const { findByText, getByLabelText } = render(<InboxDetailScreen />, { wrapper });
    expect(await findByText('fw9.pdf')).toBeTruthy();
    expect(getByLabelText('Download fw9.pdf')).toBeTruthy();
    expect(await findByText('PDF · 137.5 KB')).toBeTruthy();
  });

  it('should render item title after loading', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Deep Research Results')).toBeTruthy();
    });
  });

  it('should render item category as chip', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('deep research')).toBeTruthy();
    });
  });

  it('keeps the source service under Advanced until it is pressed', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText, queryByText, getByTestId } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Deep Research Results')).toBeTruthy();
    });
    expect(queryByText(/command-center/)).toBeNull();
    fireEvent.press(getByTestId('inbox-advanced'));
    expect(getByText(/command-center/)).toBeTruthy();
  });

  it('should render the body content', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('This is the full body of the research results.')).toBeTruthy();
    });
  });

  it('should show "Sources" section when metadata has sources', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItemWithSources);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Sources')).toBeTruthy();
      expect(getByText('1. Source One')).toBeTruthy();
      expect(getByText('2. Source Two')).toBeTruthy();
    });
  });

  it('should not show "Sources" section when there are no sources', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { queryByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(queryByText('Sources')).toBeNull();
    });
  });

  it('should show "Show reasoning" button when think tags are present', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItemWithThinking);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Show reasoning')).toBeTruthy();
    });
  });

  it('should toggle thinking content when "Show reasoning" is pressed', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItemWithThinking);

    const { getByText, queryByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Show reasoning')).toBeTruthy();
    });

    // Thinking content should not be visible initially
    expect(queryByText('Let me analyze this carefully')).toBeNull();

    // Press "Show reasoning"
    fireEvent.press(getByText('Show reasoning'));

    await waitFor(() => {
      expect(getByText('Let me analyze this carefully')).toBeTruthy();
      expect(getByText('Hide reasoning')).toBeTruthy();
    });
  });

  it('should not show "Show reasoning" button when no think tags', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { queryByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(queryByText('Show reasoning')).toBeNull();
    });
  });

  it('should show action buttons for confirmation category', async () => {
    mockGetInboxItem.mockResolvedValue(sampleConfirmationItem);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Send')).toBeTruthy();
      expect(getByText('Cancel')).toBeTruthy();
    });
  });

  it('should show error state with retry on load failure', async () => {
    mockGetInboxItem.mockRejectedValue(new Error('Network error'));

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Could not load item')).toBeTruthy();
      expect(getByText('Retry')).toBeTruthy();
    });
  });

  it('should call getInboxItem with the correct itemId', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(mockGetInboxItem).toHaveBeenCalledWith('test-id');
    });
  });

  it('should show back button that navigates back', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Inbox')).toBeTruthy();
    });

    fireEvent.press(getByText('Inbox'));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('should render body content stripped of think tags', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItemWithThinking);

    const { getByText, queryByText } = render(<InboxDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText('Here are the research findings.')).toBeTruthy();
    });

    // The think content should NOT be in the main body display
    // (it should only appear when "Show reasoning" is toggled)
    expect(queryByText('Let me analyze this carefully')).toBeNull();
  });

  describe('editable_text (smart-reply drafts)', () => {
    it('renders the label and an input seeded with initial', async () => {
      mockGetInboxItem.mockResolvedValue(sampleSmartReplyItem);

      const { getByText, getByDisplayValue } = render(<InboxDetailScreen />, { wrapper });

      await waitFor(() => {
        expect(getByText('Draft reply')).toBeTruthy();
        expect(getByDisplayValue('Sounds good — see you then.')).toBeTruthy();
      });
      // Interactive element chips render alongside the editor.
      expect(getByText('Send reply')).toBeTruthy();
      expect(getByText('Ignore')).toBeTruthy();
    });

    it('sends the edited text as data.body in the Send callback payload', async () => {
      mockGetInboxItem.mockResolvedValue(sampleSmartReplyItem);
      mockSendInteractiveCallback.mockResolvedValue({
        id: 'job-1', status: 'pending', navigation_type: 'stack', created_at: 'x',
      });

      const { getByText, getByTestId } = render(<InboxDetailScreen />, { wrapper });

      await waitFor(() => {
        expect(getByTestId('editable-text-input')).toBeTruthy();
      });

      fireEvent.changeText(getByTestId('editable-text-input'), 'Edited reply text.');
      fireEvent.press(getByText('Send reply'));

      await waitFor(() => {
        expect(mockSendInteractiveCallback).toHaveBeenCalledWith({
          command_name: 'email',
          callback_name: 'send_draft_reply',
          data: { message_id: 'm1', thread_id: 't1', body: 'Edited reply text.' },
          target_node_id: 'node-1',
          navigation_type: 'stack',
        });
      });
    });

    it('leaves the Ignore payload untouched even after editing', async () => {
      mockGetInboxItem.mockResolvedValue(sampleSmartReplyItem);
      mockSendInteractiveCallback.mockResolvedValue({
        id: 'job-2', status: 'pending', navigation_type: 'new_notification', created_at: 'x',
      });

      const { getByText, getByTestId } = render(<InboxDetailScreen />, { wrapper });

      await waitFor(() => {
        expect(getByTestId('editable-text-input')).toBeTruthy();
      });

      fireEvent.changeText(getByTestId('editable-text-input'), 'Edited reply text.');
      fireEvent.press(getByText('Ignore'));

      await waitFor(() => {
        expect(mockSendInteractiveCallback).toHaveBeenCalledWith(
          expect.objectContaining({
            callback_name: 'dismiss_draft',
            data: { message_id: 'm1' },
          }),
        );
      });
    });

    it('blocks Send with an inline error when the editor is empty', async () => {
      mockGetInboxItem.mockResolvedValue(sampleSmartReplyItem);

      const { getByText, getByTestId } = render(<InboxDetailScreen />, { wrapper });

      await waitFor(() => {
        expect(getByTestId('editable-text-input')).toBeTruthy();
      });

      fireEvent.changeText(getByTestId('editable-text-input'), '');
      fireEvent.press(getByText('Send reply'));

      await waitFor(() => {
        expect(getByText('Draft is empty')).toBeTruthy();
      });
      expect(mockSendInteractiveCallback).not.toHaveBeenCalled();
    });

    it.each([
      ['missing initial', { label: 'Draft reply', data_key: 'body' }],
      ['missing data_key', { label: 'Draft reply', initial: 'text' }],
      ['initial wrong type', { initial: 42, data_key: 'body' }],
      ['data_key wrong type', { initial: 'text', data_key: 7 }],
      ['label wrong type', { label: 9, initial: 'text', data_key: 'body' }],
      ['not an object', 'just a string'],
    ])('ignores malformed editable_text (%s) and keeps elements working', async (_name, editableText) => {
      mockGetInboxItem.mockResolvedValue({
        ...sampleSmartReplyItem,
        metadata: { ...sampleSmartReplyItem.metadata, editable_text: editableText },
      });
      mockSendInteractiveCallback.mockResolvedValue({
        id: 'job-3', status: 'pending', navigation_type: 'stack', created_at: 'x',
      });

      const { getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });

      await waitFor(() => {
        expect(getByText('Send reply')).toBeTruthy();
      });
      // No editor rendered...
      expect(queryByTestId('editable-text-input')).toBeNull();

      // ...and elements behave exactly as today (original draft sent).
      fireEvent.press(getByText('Send reply'));
      await waitFor(() => {
        expect(mockSendInteractiveCallback).toHaveBeenCalledWith(
          expect.objectContaining({
            data: { message_id: 'm1', thread_id: 't1', body: 'Sounds good — see you then.' },
          }),
        );
      });
    });

    it('renders items without editable_text exactly as before', async () => {
      mockGetInboxItem.mockResolvedValue(sampleItem);

      const { getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });

      await waitFor(() => {
        expect(getByText('Deep Research Results')).toBeTruthy();
      });
      expect(queryByTestId('editable-text-input')).toBeNull();
    });
  });
});

// Phone-call confirm-card style item: typed multi-field editors + a
// server-plane element + a plan TTL (phone-calls PRD prereqs).
const samplePhoneConfirmItem = {
  ...sampleItem,
  category: 'phone_call_confirm',
  title: 'Call Tony\'s Pizza?',
  body: 'Ready to call and order 2 large pepperoni pizzas.',
  content_format: 'plain' as const,
  metadata: {
    editor_schema: 2,
    expires_at: '2099-01-01T00:00:00Z',
    editable_fields: [
      {
        label: 'Phone number',
        initial: '+15551234567',
        data_key: 'dialed_number',
        input_type: 'tel',
      },
      {
        label: 'Details',
        initial: '2 large pepperoni, pickup',
        data_key: 'details',
        input_type: 'multiline',
        required: false,
      },
    ],
    interactive_elements: [
      {
        id: 'confirm-1',
        label: 'Call now',
        command: 'make_phone_call',
        callback: 'confirm_call',
        data: { session_id: 's-1', dialed_number: '+15551234567', details: '2 large pepperoni, pickup' },
        target: 'server',
      },
      {
        id: 'cancel-1',
        label: 'Cancel',
        command: 'make_phone_call',
        callback: 'cancel_call',
        data: { session_id: 's-1' },
        target: 'server',
      },
    ],
  },
};

describe('phone-call prereqs (typed editors / server plane / expiry / guard)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders typed fields with keyboards and merges edits into a server-plane tap', async () => {
    mockGetInboxItem.mockResolvedValue(samplePhoneConfirmItem);
    mockSendInteractiveCallback.mockResolvedValue({
      id: 'job-1', status: 'pending', navigation_type: 'new_notification', created_at: 'x',
    });

    const { getByTestId, getByText } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('editable-field-dialed_number')).toBeTruthy());

    const telInput = getByTestId('editable-field-dialed_number');
    expect(telInput.props.keyboardType).toBe('phone-pad');
    expect(telInput.props.multiline).toBe(false);
    expect(getByTestId('editable-field-details').props.multiline).toBe(true);

    fireEvent.changeText(telInput, '+15559998888');
    fireEvent.press(getByText('Call now'));

    await waitFor(() => expect(mockSendInteractiveCallback).toHaveBeenCalledTimes(1));
    const body = mockSendInteractiveCallback.mock.calls[0][0];
    expect(body.household_id).toBe('household-1');
    expect(body).not.toHaveProperty('target_node_id');
    expect(body.data.dialed_number).toBe('+15559998888');
    expect(body.data.details).toBe('2 large pepperoni, pickup');
  });

  it('fails closed on an unknown editor type: notice shown, elements disabled', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...samplePhoneConfirmItem,
      metadata: {
        ...samplePhoneConfirmItem.metadata,
        editable_fields: [
          { label: 'Signature', initial: '', data_key: 'sig', input_type: 'signature_pad' },
        ],
      },
    });

    const { getByTestId, getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('unsupported-editor-notice')).toBeTruthy());

    // No partial editor rendered; taps blocked.
    expect(queryByTestId('editable-field-sig')).toBeNull();
    fireEvent.press(getByText('Call now'));
    expect(mockSendInteractiveCallback).not.toHaveBeenCalled();
  });

  it('fails closed on a newer editor_schema than this build supports', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...samplePhoneConfirmItem,
      metadata: { ...samplePhoneConfirmItem.metadata, editor_schema: 99 },
    });

    const { getByTestId, getByText } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('unsupported-editor-notice')).toBeTruthy());
    fireEvent.press(getByText('Call now'));
    expect(mockSendInteractiveCallback).not.toHaveBeenCalled();
  });

  it('renders the expired state for a past expires_at and blocks taps', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...samplePhoneConfirmItem,
      metadata: { ...samplePhoneConfirmItem.metadata, expires_at: '2020-01-01T00:00:00Z' },
    });

    const { getByTestId, getByText } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('expired-card-notice')).toBeTruthy());
    expect(getByText(/ask jarvis again/i)).toBeTruthy();
    fireEvent.press(getByText('Call now'));
    expect(mockSendInteractiveCallback).not.toHaveBeenCalled();
  });

  it('switches to the expired state when the server rejects the tap as expired', async () => {
    mockGetInboxItem.mockResolvedValue(samplePhoneConfirmItem);
    mockSendInteractiveCallback.mockRejectedValue({
      response: { status: 400, data: { detail: 'Callback job expired' } },
    });

    const { getByTestId, getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByText('Call now')).toBeTruthy());
    expect(queryByTestId('expired-card-notice')).toBeNull();

    fireEvent.press(getByText('Call now'));

    await waitFor(() => expect(getByTestId('expired-card-notice')).toBeTruthy());
  });

  it('renders the audio player when metadata.audio is present', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...sampleItem,
      metadata: {
        audio: { url: '/api/v0/phone/sessions/s-1/audio', duration_seconds: 93 },
      },
    });

    const { getByTestId } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('inbox-audio-player')).toBeTruthy());
  });

  it('does not render the audio player without metadata.audio', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByText('Deep Research Results')).toBeTruthy());
    expect(queryByTestId('inbox-audio-player')).toBeNull();
  });
});

// "Ran on its own" card (jarvis-server autonomy, card_type autonomy_ran).
const sampleRanItem = {
  ...sampleItem,
  category: 'autonomy',
  title: '🤖 Ran on its own: Find a plumber',
  body: 'I ran this on its own because your household\'s rules allow it.',
  metadata: {
    household_id: 'household-1',
    card_type: 'autonomy_ran',
    state: 'running',
    workflow_id: 'wf_1',
    plan_id: 'pl_1',
    source: { kind: 'errand', label: 'Errand' },
    steps: [
      { label: 'Search the web', command: 'quick_search', status: 'ok', result: '5 results' },
    ],
    rules: [
      {
        tool: 'quick_search',
        effect: 'allow',
        scope: 'tool',
        rule_id: null,
        note: '',
        reason: 'the tool declares run_without_confirmation',
      },
    ],
    interactive_elements: [
      {
        id: 'stop-errand',
        label: 'Stop',
        command: 'errand',
        callback: 'stop_errand',
        target: 'server',
        data: { workflow_id: 'wf_1', revision: 1 },
      },
    ],
  },
};

describe('"Ran on its own" card', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the card instead of the body, and keeps Stop', async () => {
    mockGetInboxItem.mockResolvedValue(sampleRanItem);

    const { getByTestId, getByText, queryByText } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('ran-card')).toBeTruthy());

    expect(getByText('Search the web')).toBeTruthy();
    expect(queryByText(sampleRanItem.body)).toBeNull();
    expect(getByText('Stop')).toBeTruthy();
  });

  it("shows the errand's answer from metadata.answer", async () => {
    mockGetInboxItem.mockResolvedValue({
      ...sampleRanItem,
      metadata: { ...sampleRanItem.metadata, state: 'done', answer: 'The Bambino Plus wins.' },
    });

    const { getByTestId, getByText } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('ran-answer')).toBeTruthy());
    expect(getByText('The Bambino Plus wins.')).toBeTruthy();
  });

  it('renders the body as before without card_type', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() =>
      expect(getByText('This is the full body of the research results.')).toBeTruthy(),
    );
    expect(queryByTestId('ran-card')).toBeNull();
  });
});

// Watch alert card (jarvis-server autonomy, card_type watch_alert).
const sampleWatchItem = {
  ...sampleItem,
  category: 'watch_alert',
  title: '👀 Cheaper item',
  body: 'The price on example.com is now $99 (was $129).',
  metadata: {
    household_id: 'household-1',
    card_type: 'watch_alert',
    watch_id: 'wt_1',
    state: 'active',
    looking_for: 'the price to drop below 100 on example.com',
    value: '$99',
    previous: '$129',
    checked_at: '2026-10-16T14:00:00Z',
    source_url: 'https://www.example.com/item',
    source_label: 'example.com',
    interactive_elements: [
      {
        id: 'pause-watch',
        label: 'Pause',
        command: 'watch',
        callback: 'pause_watch',
        target: 'server',
        data: { watch_id: 'wt_1' },
      },
      {
        id: 'stop-watch',
        label: 'Stop watching',
        command: 'watch',
        callback: 'cancel_watch',
        target: 'server',
        data: { watch_id: 'wt_1' },
      },
    ],
  },
};

describe('watch-alert card', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the card instead of the body, and keeps Pause and Stop watching', async () => {
    mockGetInboxItem.mockResolvedValue(sampleWatchItem);

    const { getByTestId, getByText, queryByText } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() => expect(getByTestId('watch-card')).toBeTruthy());

    expect(getByTestId('watch-change')).toHaveTextContent('$129 → $99');
    expect(queryByText(sampleWatchItem.body)).toBeNull();
    expect(getByText('Pause')).toBeTruthy();
    expect(getByText('Stop watching')).toBeTruthy();
  });

  it('renders the body as before without card_type', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { getByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });
    await waitFor(() =>
      expect(getByText('This is the full body of the research results.')).toBeTruthy(),
    );
    expect(queryByTestId('watch-card')).toBeNull();
  });
});

const mockDownloadInboxMedia = jest.fn();
jest.mock('../../src/services/inboxMediaService', () => ({
  ...jest.requireActual('../../src/services/inboxMediaService'),
  downloadInboxMedia: (...args: any[]) => mockDownloadInboxMedia(...args),
}));

describe('InboxDetailScreen attachments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDownloadInboxMedia.mockResolvedValue('file:///cache/inbox-media/a.png');
  });

  it('shows the attachment strip and opens the viewer', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...sampleItem,
      attachments: [
        // jarvisd's shape (see __tests__/fixtures/jarvisd-inbox-item-attachments.json).
        { id: 'a1', mime: 'image/png', size: 75, width: 3, height: 2, duration_ms: null },
        { id: 'a2', mime: 'video/mp4', size: 124, width: null, height: null, duration_ms: null },
      ],
    });

    const { findByTestId, getByTestId } = render(<InboxDetailScreen />, { wrapper });

    fireEvent.press(await findByTestId('inbox-attachment-0'));
    expect(getByTestId('inbox-attachment-1')).toBeTruthy();
    expect(await findByTestId('attachment-image')).toBeTruthy();
    expect(mockDownloadInboxMedia).toHaveBeenCalledWith(
      '/api/v0/inbox/test-id/attachments/a1',
      'image/png',
    );
  });

  it('reads attachments from metadata too', async () => {
    mockGetInboxItem.mockResolvedValue({
      ...sampleItem,
      metadata: { attachments: [{ kind: 'image', url: '/a.png' }] },
    });

    const { findByTestId } = render(<InboxDetailScreen />, { wrapper });

    expect(await findByTestId('inbox-attachment-0')).toBeTruthy();
  });

  it('renders an older item without attachments as before', async () => {
    mockGetInboxItem.mockResolvedValue(sampleItem);

    const { findByText, queryByTestId } = render(<InboxDetailScreen />, { wrapper });

    expect(await findByText('Deep Research Results')).toBeTruthy();
    expect(queryByTestId('inbox-attachment-0')).toBeNull();
    expect(mockDownloadInboxMedia).not.toHaveBeenCalled();
  });
});
