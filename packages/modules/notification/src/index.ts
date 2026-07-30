export { createNotificationRoutes, notificationRoutes } from './routes.js';
export {
  recordNotification,
  listForUser,
  listAll,
  getById,
  markRead,
  markUnread,
  deleteForUser,
  deleteAllForUser,
  countUnread,
  markAllRead,
} from './store.js';
export type { ListNotificationsOpts } from './store.js';
export type { NotificationRecord, CreateNotificationInput } from './types.js';
