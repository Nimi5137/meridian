export function opportunityListingStatusLabel(status: string): string {
  switch (status) {
    case 'ACTIVE_VERIFIED':
      return 'Open status confirmed by source';
    case 'ACTIVE_UNVERIFIED':
      return 'Not yet confirmed open';
    case 'STALE':
      return 'Needs re-verification';
    case 'CLOSED':
      return 'Closed';
    case 'EXPIRED':
      return 'Expired';
    case 'SOURCE_UNAVAILABLE':
      return 'Source unavailable';
    case 'REJECTED':
      return 'Listing rejected';
    default:
      return 'Availability not confirmed';
  }
}
