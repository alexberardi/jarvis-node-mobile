import React from 'react';
import { render } from '@testing-library/react-native';

const mockMounts: boolean[] = [];
jest.mock('react-native-paper', () => {
  const mockReact = require('react');
  const PaperMenu = ({ visible }: { visible: boolean }) => {
    mockReact.useEffect(() => {
      mockMounts.push(visible);
    }, []);
    return null;
  };
  PaperMenu.Item = () => null;
  return { Menu: PaperMenu };
});

import Menu from '../../src/components/Menu';

it('gives Paper a fresh menu each time it opens, so no state from the last close is left', () => {
  const props = { anchor: <></>, onDismiss: () => {}, children: null };
  const { rerender } = render(<Menu {...props} visible={false} />);
  rerender(<Menu {...props} visible />);
  rerender(<Menu {...props} visible />);
  rerender(<Menu {...props} visible={false} />);
  rerender(<Menu {...props} visible />);
  // Mounted closed, then once per open; staying open or closing keeps the same instance.
  expect(mockMounts).toEqual([false, true, true]);
});
