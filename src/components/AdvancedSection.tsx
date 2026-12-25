import React from 'react';
import { List } from 'react-native-paper';

/**
 * The writing rules' Advanced fold (jarvis-server docs/SIMPLE-SETUP.md): anything
 * technical (ids, addresses, raw fields) sits here, collapsed until pressed.
 */
export const AdvancedSection = ({
  description,
  testID = 'advanced',
  children,
}: {
  description?: string;
  testID?: string;
  children: React.ReactNode;
}) => (
  <List.Accordion
    testID={testID}
    title="Advanced"
    description={description}
    left={(props) => <List.Icon {...props} icon="tune-variant" />}
  >
    {children}
  </List.Accordion>
);

