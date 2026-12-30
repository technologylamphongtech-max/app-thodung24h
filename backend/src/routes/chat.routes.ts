import { Router } from 'express';
import { ChatController } from '../controllers/ChatController';
import { authMiddleware } from '../middleware/auth';

const router = Router();

router.use(authMiddleware);

router.get('/conversations', ChatController.getMyConversations);
router.get('/:bookingId', ChatController.getMessages);
router.get('/:bookingId/unread', ChatController.getUnreadCount);
router.post('/send', ChatController.sendMessage);

export default router;
