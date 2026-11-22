import { matchesOrderSearch } from './order-search';

export interface SpecialOrderFilterState {
  delayed: boolean;
  exception: boolean;
}

/**
 * Apply a status/view filter and the operator's text search as one predicate.
 * Special buckets (DELAYED / EXCEPTIONS / IN_DELIVERY) must not return early:
 * search remains active regardless of which bucket is selected.
 */
export function matchesOrderFilter(
  statusFilter: string,
  status: string,
  special: SpecialOrderFilterState,
  query: string,
  fields: readonly unknown[],
): boolean {
  let statusMatches = true;
  switch (statusFilter) {
    case 'DELAYED':
      statusMatches = special.delayed;
      break;
    case 'EXCEPTIONS':
      statusMatches = special.exception;
      break;
    case 'IN_DELIVERY':
      statusMatches = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(status);
      break;
    default:
      statusMatches = !statusFilter || status === statusFilter;
  }
  return statusMatches && matchesOrderSearch(query, fields);
}
