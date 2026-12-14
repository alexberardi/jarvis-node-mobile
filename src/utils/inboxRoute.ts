
/** The inbox screen that opens a card of this category; each takes `{ itemId }`. */
export const inboxRouteForCategory = (
  category: string,
): 'InboxDetail' | 'AdapterProposal' | 'AdapterDeployed' | 'InteractiveList' => {
  switch (category) {
    case 'adapter_proposal':
      return 'AdapterProposal';
    case 'adapter_deployed':
      return 'AdapterDeployed';
    case 'interactive_list':
      return 'InteractiveList';
    default:
      return 'InboxDetail';
  }
};
