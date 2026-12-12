import { NotificationItem } from './notification.model';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Types that are addressed to the SERVICE PROVIDER side of a request (everything else goes to the requester). */
const PROVIDER_SIDE_TYPES = new Set(['ServiceRequestSubmitted', 'ServiceReviewAdded', 'ServiceInquiryReceived']);

/**
 * The in-app route a notification opens, or null when it has none. Ids are only used to build a path
 * (and only when they look like ids); the target page decides, with the signed-in account, whether this
 * person may see it -- a notification never grants access.
 */
export function routeForNotification(item: Pick<NotificationItem, 'type' | 'target' | 'propertyId' | 'relatedEntityId'>): string[] | null {
  const kind = item.target?.kind;
  const entityId = validId(item.target?.id ?? item.relatedEntityId);
  const propertyId = validId(item.target?.propertyId ?? item.propertyId);

  switch (kind) {
    case 'messages':
      return propertyId ? ['/messages', propertyId] : ['/messages'];
    case 'property':
      return propertyId ? ['/properties', propertyId] : null;
    case 'my-listings':
      return ['/my-listings'];
    case 'listing-demand':
      return propertyId ? ['/search-requests/for-listing', propertyId] : ['/search-requests/board'];
    case 'visit':
      return ['/visits'];
    case 'short-stay-booking':
      return ['/short-stay/bookings'];
    case 'service-request':
      if (item.type && PROVIDER_SIDE_TYPES.has(item.type)) {
        return entityId ? ['/provider/requests', entityId] : ['/provider/requests'];
      }
      // The requester's side: the request itself when the notification names one (the page highlights it), else the list.
      return entityId ? ['/my-services', entityId] : ['/my-services'];
    case 'provider-application':
      return ['/services/join'];
    case 'admin-listing-report':
      return entityId ? ['/admin/listing-reports', entityId] : ['/admin/listing-reports'];
    case 'admin-investment':
      return entityId ? ['/admin/investments', entityId] : ['/admin/investments'];
    case 'my-listing-report':
      return entityId ? ['/my-reports', entityId] : ['/my-reports'];
    case 'agency-invitation':
    case 'agency':
      return ['/my-agency'];
    case 'agency-investment':
      // Addressed to an office: its own investment project (returned, approved or published).
      return entityId ? ['/my-agency/investments', entityId] : ['/my-agency/investments'];
    case 'valuation':
      // The customer's own request: its office answers, or why it closed.
      return entityId ? ['/valuation', entityId] : ['/valuation'];
    case 'office-lead':
      // Addressed to an office: one public buy/rent request assigned to it (the id is the assignment id).
      return entityId ? ['/my-agency/leads', entityId] : ['/my-agency/leads'];
    case 'my-requests':
      // Addressed to the customer: their own public buy/rent request (waiting for their confirmation, or closed).
      return ['/my-requests'];
    case 'valuation-office':
      // Addressed to an office: its valuation inbox.
      return ['/my-agency/valuations'];
    case 'profile':
      return entityId ? ['/users', entityId] : null;
    case 'phone-verify':
      return ['/profile/phone-reverify'];
    case 'pricing':
      return ['/pricing'];
    case 'billing':
      return ['/payments'];
    case 'admin-lead':
      // Addressed to an administrator: a request that found no office (the id is the lead id).
      return entityId ? ['/admin/leads', entityId] : ['/admin/leads'];
    case 'admin-contact':
      return entityId ? ['/admin/messages', entityId] : ['/admin/messages'];
    case 'notifications':
      return ['/notifications'];
    case 'saved-searches':
      return ['/saved-searches'];
    case 'referrals':
      return ['/referrals'];
    case 'investment':
      // A project the person follows posted an update (QA phase 25, P25-D07); the public page decides who may see it.
      return entityId ? ['/investments', entityId] : ['/investments'];
    default:
      return null;
  }
}

function validId(value: string | null | undefined): string | null {
  return value && GUID.test(value) ? value : null;
}
