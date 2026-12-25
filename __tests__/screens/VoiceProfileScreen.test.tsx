import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import VoiceProfileScreen from '../../src/screens/Settings/VoiceProfileScreen';
import { lightTheme } from '../../src/theme';
import {
  getNodeEnrollmentResult,
  getVoiceProfileStatus,
  startNodeEnrollment,
} from '../../src/api/voiceProfileApi';
import { listNodes } from '../../src/api/nodeApi';

// Your voice (SIMPLE-SETUP N4, mockup PhoneVoice): pick a speaker or a family computer under
// "Recording on", read 3 sentences there, the technical parts under Advanced.

const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack }),
}));

jest.mock('../../src/auth/AuthContext', () => ({
  useAuth: () => ({ state: { activeHouseholdId: 'hh-1' } }),
}));

jest.mock('../../src/theme/ThemeProvider', () => ({
  useThemePreference: () => ({
    paperTheme: require('../../src/theme').lightTheme,
  }),
}));

jest.mock('../../src/api/voiceProfileApi', () => ({
  getVoiceProfileStatus: jest.fn(),
  deleteVoiceProfile: jest.fn(),
  getNodeEnrollmentResult: jest.fn(),
  startNodeEnrollment: jest.fn(),
  startNodeVerification: jest.fn(),
}));

jest.mock('../../src/components/HelpIcon', () => ({ HelpIcon: () => null }));

jest.mock('../../src/api/nodeApi', () => ({ listNodes: jest.fn().mockResolvedValue([]) }));

const pi = { node_id: 'pi-1', room: 'Kitchen', online: true, user: null, install_mode: 'tarball', node_kind: null, name: 'kitchen-pi' };
const familyPC = { node_id: 'agent-1', room: 'Office PC', online: true, user: null, node_kind: 'desktop', capabilities: { who_uses: 'family' } };
const myLaptop = { node_id: 'agent-2', room: 'Sam laptop', online: true, user: null, node_kind: 'desktop', capabilities: { who_uses: 'me' } };

const renderScreen = () =>
  render(
    <PaperProvider theme={lightTheme}>
      <VoiceProfileScreen />
    </PaperProvider>,
  );

const status = (s: object) => (getVoiceProfileStatus as jest.Mock).mockResolvedValue(s);

beforeEach(() => {
  jest.clearAllMocks();
  (listNodes as jest.Mock).mockResolvedValue([]);
});

describe('VoiceProfileScreen — the PhoneVoice board', () => {
  it('shows the first sentence, the Recording on row and the privacy line', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([pi, familyPC]);
    const { findByText, getByText, findByTestId } = renderScreen();

    expect(await findByText('Sentence 1 of 3')).toBeTruthy();
    expect(getByText('Teach Jarvis your voice')).toBeTruthy();
    expect(getByText('Recording on')).toBeTruthy();
    expect((await findByTestId('voice-target-kind-pi-1')).props.accessibilityLabel).toBe('Raspberry Pi');
    expect((await findByTestId('voice-target-kind-agent-1')).props.accessibilityLabel).toBe('Computer');
    expect(getByText(/^“Please set a timer/)).toBeTruthy();
    expect(getByText(/Your voice stays on your home’s Jarvis/)).toBeTruthy();
    fireEvent.press(getByText('Do this later'));
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('records on the picked speaker and says it is listening', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([pi]);
    (startNodeEnrollment as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { findByTestId, findByText } = renderScreen();

    await findByTestId('voice-target-pi-1');
    await act(async () => {
      fireEvent.press(await findByTestId('voice-start-enrollment'));
    });
    await waitFor(() => expect(startNodeEnrollment).toHaveBeenCalled());
    expect((startNodeEnrollment as jest.Mock).mock.calls[0][0]).toBe('pi-1');
    // A Pi goes by its room, not its host name.
    expect(await findByText('The Kitchen speaker is listening…')).toBeTruthy();
  });

  it('moves through the 3 sentences and ends on Jarvis knows your voice', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([pi]);
    (startNodeEnrollment as jest.Mock).mockResolvedValue({ request_id: 'req-1' });
    let pending = true;
    (getNodeEnrollmentResult as jest.Mock).mockImplementation(async () => (pending ? null : { success: true }));
    const { findByTestId, findByText } = renderScreen();

    await findByTestId('voice-target-pi-1');
    await act(async () => {
      fireEvent.press(await findByTestId('voice-start-enrollment'));
    });
    expect(await findByText('Sentence 1 of 3')).toBeTruthy();
    pending = false;
    expect(await findByText('Sentence 2 of 3', {}, { timeout: 3000 })).toBeTruthy();
    expect(await findByText('Jarvis knows your voice', {}, { timeout: 5000 })).toBeTruthy();
    expect(startNodeEnrollment).toHaveBeenCalledTimes(3);
  }, 10000);

  it('a family computer can record', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([pi, familyPC]);
    (startNodeEnrollment as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { findByTestId, findByText } = renderScreen();

    fireEvent.press(await findByTestId('voice-target-agent-1'));
    await act(async () => {
      fireEvent.press(await findByTestId('voice-start-enrollment'));
    });
    await waitFor(() => expect(startNodeEnrollment).toHaveBeenCalled());
    expect((startNodeEnrollment as jest.Mock).mock.calls[0][0]).toBe('agent-1');
    expect(await findByText('Office PC is listening…')).toBeTruthy();
  });

  it('a “just me” computer cannot be picked, and says why', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([myLaptop, pi]);
    (startNodeEnrollment as jest.Mock).mockReturnValue(new Promise(() => {}));
    const { findByTestId, findByText } = renderScreen();

    expect(
      await findByText(/Sam laptop answers as the person signed in to it\. To record voices on it, choose The whole family/),
    ).toBeTruthy();
    fireEvent.press(await findByTestId('voice-target-agent-2'));
    await act(async () => {
      fireEvent.press(await findByTestId('voice-start-enrollment'));
    });
    await waitFor(() => expect(startNodeEnrollment).toHaveBeenCalled());
    expect((startNodeEnrollment as jest.Mock).mock.calls[0][0]).toBe('pi-1');
  });

  it('a 409 from the server says why in words and does not wait for a recording', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([familyPC]);
    const detail =
      'This computer answers as the person signed in to it. To record voices on it, choose The whole family in its settings.';
    (startNodeEnrollment as jest.Mock).mockRejectedValue({ response: { status: 409, data: { detail } } });
    const { findByTestId, findByText } = renderScreen();

    await findByTestId('voice-target-agent-1');
    await act(async () => {
      fireEvent.press(await findByTestId('voice-start-enrollment'));
    });
    expect(await findByText(detail)).toBeTruthy();
    expect(getNodeEnrollmentResult).not.toHaveBeenCalled();
    expect(await findByTestId('voice-start-enrollment')).toBeTruthy();
  });

  it('with nothing online, says so and offers no start', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: true });
    const { findByText, queryByTestId } = renderScreen();
    expect(await findByText(/No speaker or computer is online/)).toBeTruthy();
    expect(queryByTestId('voice-start-enrollment')).toBeNull();
  });
});

describe('VoiceProfileScreen — Advanced', () => {
  it('holds the samples, test and delete once enrolled', async () => {
    status({ has_profile: true, sample_count: 3, recognition_enabled: true });
    (listNodes as jest.Mock).mockResolvedValue([pi]);
    const { findByText, getByTestId, getByText, queryByText } = renderScreen();

    expect(await findByText('Jarvis knows your voice')).toBeTruthy();
    expect(queryByText('3 samples recorded')).toBeNull();
    fireEvent.press(getByTestId('advanced-voice-toggle'));
    expect(getByText('3 samples recorded')).toBeTruthy();
    expect(getByText('Test match')).toBeTruthy();
    expect(getByText('Add one more sample')).toBeTruthy();
    expect(getByText('Re-record all 3')).toBeTruthy();
    expect(getByText('Delete profile')).toBeTruthy();
  });

  it('shows the recognition-off notice under Advanced, enrollment still available', async () => {
    status({ has_profile: false, sample_count: 0, recognition_enabled: false });
    (listNodes as jest.Mock).mockResolvedValue([pi]);
    const { findByTestId, getByTestId, getByText } = renderScreen();

    await findByTestId('voice-start-enrollment');
    fireEvent.press(getByTestId('advanced-voice-toggle'));
    expect(getByTestId('voice-recognition-off-notice')).toBeTruthy();
    expect(getByText('Speaker recognition is off for this household')).toBeTruthy();
    expect(getVoiceProfileStatus).toHaveBeenCalledWith('hh-1');
  });

  it('hides the notice when recognition is on or unreported', async () => {
    for (const s of [{ recognition_enabled: true }, {}]) {
      status({ has_profile: true, sample_count: 3, ...s });
      const { findByText, getByTestId, queryByTestId, unmount } = renderScreen();
      await findByText('Jarvis knows your voice');
      fireEvent.press(getByTestId('advanced-voice-toggle'));
      expect(queryByTestId('voice-recognition-off-notice')).toBeNull();
      unmount();
    }
  });
});
