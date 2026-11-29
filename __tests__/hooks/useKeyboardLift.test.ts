import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform, StatusBar } from 'react-native';

import { useKeyboardLift } from '../../src/hooks/useKeyboardLift';

// A bottom sheet whose resting bottom edge is at window y=800 (a tab bar sits
// below it), measured in window coordinates. measureInWindow answers later, like
// the native call, so a test can let the lift land before a measure returns.
type Handler = (e: { endCoordinates: { screenY: number } }) => void;
type Measured = (x: number, y: number, w: number, h: number) => void;

describe('useKeyboardLift', () => {
  let handlers: Record<string, Handler>;
  let pending: Measured[];
  const ref = { current: { measureInWindow: (cb: Measured) => pending.push(cb) } } as never;
  // Answer the oldest pending measure with the sheet's bottom edge at `bottom`.
  const answer = (bottom: number) => act(() => pending.shift()!(0, bottom - 300, 390, 300));
  const fire = (event: string, screenY: number) => act(() => handlers[event]({ endCoordinates: { screenY } }));

  beforeEach(() => {
    handlers = {};
    pending = [];
    StatusBar.currentHeight = 0;
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, h: Handler) => {
      handlers[event] = h;
      return { remove: jest.fn() };
    }) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['ios', 'keyboardWillShow', 'keyboardWillHide'],
    ['android', 'keyboardDidShow', 'keyboardDidHide'],
  ])('%s: lifts by the overlap with the keyboard, then drops back', (os, showEvt, hideEvt) => {
    Platform.OS = os as typeof Platform.OS;
    const { result } = renderHook(() => useKeyboardLift(ref));
    expect(result.current).toBe(0);

    // Keyboard top at 500: the sheet's bottom (800) overlaps it by 300, not by
    // the keyboard's full height from the screen bottom.
    fire(showEvt, 500);
    answer(800);
    expect(result.current).toBe(300);

    fire(hideEvt, 844);
    expect(result.current).toBe(0);
  });

  it('android: puts the keyboard in the measured frame, below the status bar', () => {
    Platform.OS = 'android';
    StatusBar.currentHeight = 50;
    const { result } = renderHook(() => useKeyboardLift(ref));
    // screenY 550 from the screen's top is 500 in measureInWindow's frame.
    fire('keyboardDidShow', 550);
    answer(800);
    expect(result.current).toBe(300);
  });

  it('ios: two show events at once lift once, not twice', () => {
    Platform.OS = 'ios';
    const { result } = renderHook(() => useKeyboardLift(ref));
    fire('keyboardWillShow', 500);
    fire('keyboardWillChangeFrame', 500);
    answer(800);
    // The second measure was taken before the lift rendered, so it still sees the resting
    // position; adding the lift already recorded to it would double it.
    answer(800);
    expect(result.current).toBe(300);
  });

  it('follows the keyboard growing while open, from the resting position', () => {
    Platform.OS = 'ios';
    const { result } = renderHook(() => useKeyboardLift(ref));
    fire('keyboardWillShow', 500);
    answer(800);
    fire('keyboardWillChangeFrame', 460);
    expect(pending).toHaveLength(0);
    expect(result.current).toBe(340);
  });

  it('does not lift a sheet the keyboard does not reach', () => {
    Platform.OS = 'ios';
    const { result } = renderHook(() => useKeyboardLift(ref));
    fire('keyboardWillShow', 500);
    answer(400);
    expect(result.current).toBe(0);
  });
});
