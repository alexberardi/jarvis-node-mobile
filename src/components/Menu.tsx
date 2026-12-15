import React, { useRef } from 'react';
import { Menu as PaperMenu, MenuProps } from 'react-native-paper';

/**
 * react-native-paper's Menu, remounted each time it opens. Paper 5.14 only clears its "shown"
 * flag when the close animation finishes, so an interrupted close (picking a board that re-renders
 * the screen) left the menu unable to open again. A fresh instance carries no such state.
 */
const Menu = (props: MenuProps) => {
  const opens = useRef(0);
  const wasVisible = useRef(props.visible);
  if (props.visible && !wasVisible.current) opens.current += 1;
  wasVisible.current = props.visible;
  return <PaperMenu key={opens.current} {...props} />;
};
Menu.Item = PaperMenu.Item;

export default Menu;
