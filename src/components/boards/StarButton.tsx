import React from 'react';
import { IconButton, useTheme } from 'react-native-paper';

import type { StarType } from '../../api/boardsApi';
import { useStar } from '../../hooks/useBoards';

/** ★ adds an item to my Favorites board; ☆ removes it (BOARDS.md Q2–Q3). */
const StarButton: React.FC<{ type: StarType; refId: string; name: string; testID?: string }> = ({ type, refId, name, testID }) => {
  const theme = useTheme();
  const { starred, toggle, busy, ready } = useStar(type, refId);
  return (
    <IconButton
      testID={testID ?? `star-${refId}`}
      icon={starred ? 'star' : 'star-outline'}
      iconColor={starred ? theme.colors.primary : theme.colors.onSurfaceVariant}
      size={22}
      disabled={!ready || busy}
      accessibilityLabel={starred ? `Remove ${name} from Favorites` : `Add ${name} to Favorites`}
      accessibilityState={{ selected: starred }}
      onPress={() => toggle().catch(() => {})}
      style={{ margin: -4 }}
    />
  );
};

export default StarButton;
