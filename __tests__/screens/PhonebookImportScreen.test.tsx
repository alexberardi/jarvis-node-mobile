import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import * as Contacts from 'expo-contacts';

import PhonebookImportScreen from '../../src/screens/Phonebook/PhonebookImportScreen';
import { lightTheme } from '../../src/theme';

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

const mockCreate = jest.fn();
const mockList = jest.fn();

jest.mock('../../src/api/phoneContactsApi', () => {
  const actual = jest.requireActual('../../src/api/phoneContactsApi');
  return {
    ...actual,
    createPhoneContact: (...a: any[]) => mockCreate(...a),
    listPhoneContacts: (...a: any[]) => mockList(...a),
  };
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);

const navigation = { goBack: jest.fn(), navigate: jest.fn() } as any;

const renderScreen = () =>
  render(<PhonebookImportScreen navigation={navigation} route={{ params: undefined } as any} />, {
    wrapper,
  });

const addressBook = [
  {
    id: 'g',
    name: 'Grandma',
    phoneNumbers: [{ number: '(555) 111-2222', label: 'mobile' }],
  },
  {
    id: 'p',
    name: 'Main St Pizza',
    phoneNumbers: [{ number: '555-333-4444', label: 'work' }],
  },
  {
    id: 'd',
    name: 'Dr. Patel',
    phoneNumbers: [{ number: '+1 555 999 0000', label: 'work' }],
  },
  { id: 'n', name: 'No Number' },
];

const saved = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  name: 'Dr. Patel',
  number: '+15559990000',
  address: null,
  source: 'manual',
  line_type: null,
  do_not_call: false,
  notes: null,
  verified_at: null,
  created_at: '2026-07-20T00:00:00Z',
  ...over,
});

describe('PhonebookImportScreen', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (Contacts.getContactsAsync as jest.Mock).mockResolvedValue({
      data: addressBook,
      hasNextPage: false,
      hasPreviousPage: false,
    });
    mockList.mockResolvedValue([saved()]);
  });

  afterEach(() => alertSpy.mockRestore());

  it('lists the address book contacts that have a number, sorted by first name', async () => {
    const { getByText, queryByText } = renderScreen();
    await waitFor(() => expect(getByText('Grandma')).toBeTruthy());
    expect(getByText('Main St Pizza')).toBeTruthy();
    expect(getByText('Contacts you add are shared with everyone in your household.')).toBeTruthy();
    expect(queryByText('No Number')).toBeNull();
    expect(Contacts.getContactsAsync).toHaveBeenCalledWith({
      fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
      sort: Contacts.SortTypes.FirstName,
    });
  });

  it('marks a contact whose number is already in the phonebook, and it cannot be picked', async () => {
    const { getByText, getByTestId } = renderScreen();
    await waitFor(() => expect(getByText('Already in your phonebook')).toBeTruthy());
    fireEvent.press(getByTestId('import-row-d:0'));
    expect(getByTestId('import-save')).toBeDisabled();
  });

  it('filters by the search box', async () => {
    const { getByText, getByTestId, queryByText } = renderScreen();
    await waitFor(() => expect(getByText('Grandma')).toBeTruthy());
    fireEvent.changeText(getByTestId('import-search'), 'pizza');
    expect(queryByText('Grandma')).toBeNull();
    expect(getByText('Main St Pizza')).toBeTruthy();
  });

  it('saves each picked contact with its name and number, then goes back', async () => {
    mockCreate.mockResolvedValue(saved());
    const { getByText, getByTestId } = renderScreen();
    await waitFor(() => expect(getByText('Grandma')).toBeTruthy());

    fireEvent.press(getByTestId('import-row-g:0'));
    fireEvent.press(getByTestId('import-row-p:0'));
    expect(getByText('Add 2')).toBeTruthy();
    fireEvent.press(getByTestId('import-save'));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate).toHaveBeenCalledWith('household-1', {
      name: 'Grandma',
      number: '(555) 111-2222',
    });
    expect(mockCreate).toHaveBeenCalledWith('household-1', {
      name: 'Main St Pizza',
      number: '555-333-4444',
    });
    expect(alertSpy).toHaveBeenCalledWith('Contacts added', 'Added 2.');
  });

  it('keeps going when one is refused and names it in the summary', async () => {
    mockCreate
      .mockResolvedValueOnce(saved())
      .mockRejectedValueOnce({
        response: { status: 400, data: { detail: 'That number can’t be called.' } },
      });
    const { getByText, getByTestId } = renderScreen();
    await waitFor(() => expect(getByText('Grandma')).toBeTruthy());

    fireEvent.press(getByTestId('import-row-g:0'));
    fireEvent.press(getByTestId('import-row-p:0'));
    fireEvent.press(getByTestId('import-save'));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(alertSpy).toHaveBeenCalledWith(
      'Contacts added',
      'Added 1. 1 couldn’t be added: Main St Pizza (That number can’t be called.)',
    );
  });

  it('says so when the address book has no one with a number', async () => {
    (Contacts.getContactsAsync as jest.Mock).mockResolvedValue({
      data: [{ id: 'n', name: 'No Number' }],
      hasNextPage: false,
      hasPreviousPage: false,
    });
    const { getByText } = renderScreen();
    await waitFor(() =>
      expect(getByText('None of your contacts has a phone number.')).toBeTruthy(),
    );
  });
});
