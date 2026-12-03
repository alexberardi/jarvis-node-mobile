import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';

import NodePlacementDialog from '../../src/components/NodePlacementDialog';
import { lightTheme } from '../../src/theme';
import { updateNode, type NodeInfo } from '../../src/api/nodeApi';
import { listRooms } from '../../src/api/smartHomeApi';

jest.mock('../../src/api/nodeApi', () => ({
  updateNode: jest.fn(),
  nodeErrorMessage: (_: unknown, fallback: string) => fallback,
}));
jest.mock('../../src/api/smartHomeApi', () => ({ listRooms: jest.fn() }));

const mockedUpdate = updateNode as jest.MockedFunction<typeof updateNode>;
const mockedRooms = listRooms as jest.MockedFunction<typeof listRooms>;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PaperProvider theme={lightTheme}>{children}</PaperProvider>
);

const node = { node_id: 'desk', household_id: 'hh1', room: 'desktop', name: 'omarchy', node_kind: 'desktop' } as NodeInfo;
const room = (id: string, name: string) => ({ id, name }) as Awaited<ReturnType<typeof listRooms>>[number];

describe('NodePlacementDialog', () => {
  beforeEach(() => jest.clearAllMocks());

  it('moves a computer into a household room and renames it', async () => {
    mockedRooms.mockResolvedValue([room('r1', 'Office'), room('r2', 'Den')]);
    const saved = { ...node, room: 'Office', name: 'Work laptop' };
    mockedUpdate.mockResolvedValue(saved);
    const onSaved = jest.fn();
    const { getByTestId, findByTestId } = render(
      <NodePlacementDialog node={node} visible showName onDismiss={jest.fn()} onSaved={onSaved} />,
      { wrapper },
    );
    // The current label stays pickable while it is no room.
    expect(await findByTestId('node-placement-room-desktop')).toBeTruthy();
    fireEvent.press(getByTestId('node-placement-room-Office'));
    fireEvent.changeText(getByTestId('node-placement-name'), ' Work laptop ');
    fireEvent.press(getByTestId('node-placement-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(mockedUpdate).toHaveBeenCalledWith('desk', { name: 'Work laptop', room: 'Office' });
  });

  it('has no name field for a Pi, and takes a typed room when the household has none', async () => {
    mockedRooms.mockResolvedValue([]);
    mockedUpdate.mockResolvedValue({ ...node, room: 'Study' });
    const { queryByTestId, findByTestId, getByTestId } = render(
      <NodePlacementDialog node={{ ...node, node_kind: null }} visible showName={false} onDismiss={jest.fn()} onSaved={jest.fn()} />,
      { wrapper },
    );
    expect(queryByTestId('node-placement-name')).toBeNull();
    fireEvent.changeText(await findByTestId('node-placement-room'), 'Study');
    fireEvent.press(getByTestId('node-placement-save'));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith('desk', { room: 'Study' }));
  });

  it('shows the error and keeps the dialog when saving fails', async () => {
    mockedRooms.mockResolvedValue([room('r1', 'Office')]);
    mockedUpdate.mockRejectedValue(new Error('boom'));
    const onSaved = jest.fn();
    const { findByTestId, getByTestId, findByText } = render(
      <NodePlacementDialog node={node} visible showName onDismiss={jest.fn()} onSaved={onSaved} />,
      { wrapper },
    );
    fireEvent.press(await findByTestId('node-placement-room-Office'));
    fireEvent.press(getByTestId('node-placement-save'));
    expect(await findByText('Could not save')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
