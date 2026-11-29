import { type RefObject, useEffect, useRef, useState } from 'react';
import { Keyboard, type KeyboardEvent, Platform, StatusBar, type View } from 'react-native';

/**
 * How far to raise a bottom-anchored view so its bottom edge sits on the
 * keyboard's top edge. 0 while the keyboard is hidden or doesn't overlap.
 *
 * KeyboardAvoidingView can't do this inside a modal sheet: it compares its
 * parent-relative frame with the keyboard's window position, so nested in a
 * sheet it always computes no overlap. This measures the view in window
 * coordinates instead, so a screen above a tab bar isn't over-lifted.
 *
 * Apply the result as marginBottom on the view itself.
 */
export function useKeyboardLift(ref: RefObject<View | null>): number {
  const [lift, setLift] = useState(0);
  // The view's bottom edge before any lift, measured once. Remeasuring a view that is
  // mid-lift races the render: iOS sends keyboardWillShow and keyboardWillChangeFrame
  // together, and the second measure would count the first lift twice.
  // shortcut: assumes the view's resting position is fixed while mounted; remeasure on rotation if that changes.
  const restingBottom = useRef<number | null>(null);

  useEffect(() => {
    let keyboardTop: number | null = null;
    const apply = () => {
      if (keyboardTop === null) setLift(0);
      else if (restingBottom.current !== null) setLift(Math.max(0, Math.round(restingBottom.current - keyboardTop)));
    };
    const onShow = (e: KeyboardEvent) => {
      // Android's screenY is from the top of the screen, but measureInWindow is from the
      // top of the visible frame (below the status bar); iOS uses one origin for both.
      keyboardTop =
        e.endCoordinates.screenY - (Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0);
      if (restingBottom.current !== null) return apply();
      ref.current?.measureInWindow((_x, y, _w, h) => {
        restingBottom.current ??= y + h;
        apply();
      });
    };
    const onHide = () => {
      keyboardTop = null;
      apply();
    };
    const ios = Platform.OS === 'ios';
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', onShow),
      // The keyboard can change height while open (e.g. the suggestion bar).
      ...(ios ? [Keyboard.addListener('keyboardWillChangeFrame', onShow)] : []),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', onHide),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [ref]);

  return lift;
}
