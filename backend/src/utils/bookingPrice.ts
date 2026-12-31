import { Prisma } from '@prisma/client';

// Giá gói khách đã chốt lúc đặt (đã trừ mã giảm giá) = tổng tiền hiện tại trừ vật tư đang có trong đơn.
// Đừng lấy lại service.basePrice: sẽ mất phần giảm giá, và tính theo giá mới nếu admin vừa đổi giá gói.
export async function getPackagePrice(tx: Prisma.TransactionClient, bookingId: string): Promise<number> {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { totalPrice: true, items: { where: { type: 'MATERIAL' } } },
  });
  const materials = booking.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return Math.max(0, booking.totalPrice - materials);
}
