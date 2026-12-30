import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const seedPassword = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} environment variable must be set`);
  return value;
};

async function main() {
  console.log('Bắt đầu bơm dữ liệu mẫu...');

  const salt = await bcrypt.genSalt(10);
  const adminPassword = await bcrypt.hash(seedPassword('SEED_ADMIN_PASSWORD'), salt);
  const workerPassword = await bcrypt.hash(seedPassword('SEED_WORKER_PASSWORD'), salt);
  const customerPassword = await bcrypt.hash(seedPassword('SEED_CUSTOMER_PASSWORD'), salt);
  const defaultPassword = await bcrypt.hash(seedPassword('SEED_DEFAULT_PASSWORD'), salt);

  // 1. Dọn dẹp DB
  await prisma.review.deleteMany();
  await prisma.chatMessage.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.paymentTransaction.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.service.deleteMany();
  await prisma.category.deleteMany();
  await prisma.workerProfile.deleteMany();
  await prisma.user.deleteMany();

  // 2. Tạo 3 tài khoản mẫu theo yêu cầu
  console.log('Tạo 3 tài khoản mẫu...');
  
  // Admin mẫu
  await prisma.user.create({
    data: {
      phone: '0901234567',
      fullName: 'Quản trị viên Hệ thống',
      password: adminPassword,
      role: 'ADMIN',
      status: 'ACTIVE'
    }
  });

  // Thợ mẫu
  await prisma.user.create({
    data: {
      phone: '0912345678',
      fullName: 'Thợ Demo',
      password: workerPassword,
      role: 'WORKER',
      status: 'ACTIVE',
      workerProfile: {
        create: {
          identityNumber: 'CCCD0912345678',
          idImageFront: 'https://placehold.co/400x250?text=CCCD+Mat+Truoc',
          idImageBack: 'https://placehold.co/400x250?text=CCCD+Mat+Sau',
          portraitImage: 'https://placehold.co/400x400?text=Selfie',
          kycStatus: 'APPROVED',
          balance: 2000000,
          avgRating: 4.9,
          isOnline: true
        }
      }
    }
  });

  // Khách hàng mẫu
  await prisma.user.create({
    data: {
      phone: '0987654321',
      fullName: 'Khách hàng Mẫu',
      password: customerPassword,
      role: 'CUSTOMER',
      status: 'ACTIVE'
    }
  });

  // 3. Tạo dữ liệu bổ sung (như cũ nhưng có thêm password)
  const catNames = ['Điện nước', 'Sửa máy lạnh', 'Vệ sinh nhà cửa', 'Sửa đồ gỗ', 'Lắp đặt camera'];
  const catIcons = ['electric_bolt', 'ac_unit', 'cleaning_services', 'handyman', 'videocam'];
  const createdCats = [];

  for (let i = 0; i < 5; i++) {
    const cat = await prisma.category.create({
      data: {
        name: catNames[i],
        icon: catIcons[i]
      }
    });
    createdCats.push(cat);
  }

  const createdServices = [];
  for (const cat of createdCats) {
    for (let j = 1; j <= 3; j++) {
      const svc = await prisma.service.create({
        data: {
          categoryId: cat.id,
          name: `${cat.name} gói ${j}`,
          description: `Mô tả cho ${cat.name} gói ${j}`,
          basePrice: 150000 * j,
          imageUrl: `https://placehold.co/150?text=${cat.name}+${j}`
        }
      });
      createdServices.push(svc);
    }
  }

  console.log('Đã bơm xong dữ liệu mẫu và 3 tài khoản chính.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
