import { logger } from '../../config/logger.js';
import type { NotificationMessage, NotificationProvider } from '../interfaces.js';

export class NoopNotificationProvider implements NotificationProvider {
  async send(message: NotificationMessage): Promise<void> {
    logger.info({ to: message.to, subject: message.subject }, 'Notification queued (noop)');
  }
}

