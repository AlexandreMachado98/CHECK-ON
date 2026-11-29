import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // 1. Create a Primary Tenant (System Owner)
  const masterTenant = await prisma.tenant.upsert({
    where: { cnpj: '00000000000000' },
    update: {},
    create: {
      name: 'CHECK-ON PLATAFORMA',
      cnpj: '00000000000000',
      plan: 'ENTERPRISE',
    },
  });

  // 2. Create Roles for the Master Tenant
  const superAdminRole = await prisma.role.upsert({
    where: {
      tenantId_name: {
        tenantId: masterTenant.id,
        name: 'SUPER_ADMIN',
      },
    },
    update: {},
    create: {
      tenantId: masterTenant.id,
      name: 'SUPER_ADMIN',
      permissions: '["*"]',
      isSystem: true,
    },
  });

  // 3. Create Super Admin User
  // Em produção, a senha inicial vem de SEED_ADMIN_PASSWORD; a senha de exemplo só vale em desenvolvimento.
  const isProduction = process.env.NODE_ENV === 'production';
  const password = process.env.SEED_ADMIN_PASSWORD || (isProduction ? '' : 'admin123');
  if (password.length < 12 && isProduction) {
    throw new Error('Defina SEED_ADMIN_PASSWORD com pelo menos 12 caracteres para rodar o seed em produção.');
  }
  const hash = await bcrypt.hash(password, 10);
  await prisma.user.upsert({
    where: { email: 'admin@checkon.com' },
    update: isProduction ? {} : { passwordHash: hash },
    create: {
      tenantId: masterTenant.id,
      email: 'admin@checkon.com',
      name: 'Administrador do Sistema',
      passwordHash: hash,
      roleId: superAdminRole.id,
    },
  });

  if (isProduction) {
    console.log('Seed de produção concluído: apenas a plataforma e o super admin foram criados.');
    return;
  }

  // 4. Create an Example Customer Tenant (Empresa A)
  const empA = await prisma.tenant.upsert({
    where: { cnpj: '11111111111111' },
    update: {},
    create: {
      name: 'Transportes Alpha',
      cnpj: '11111111111111',
      plan: 'PRO',
    },
  });

  // 5. Create Role for Empresa A
  const gestorRole = await prisma.role.upsert({
    where: {
      tenantId_name: {
        tenantId: empA.id,
        name: 'GESTOR',
      },
    },
    update: {},
    create: {
      tenantId: empA.id,
      name: 'GESTOR',
      permissions: '["users:read", "users:write", "vehicles:read", "vehicles:write"]',
      isSystem: true,
    },
  });

  // 6. Create Gestor User
  const gestor = await prisma.user.upsert({
    where: { email: 'gestor@alpha.com' },
    update: {
      passwordHash: hash,
    },
    create: {
      tenantId: empA.id,
      email: 'gestor@alpha.com',
      name: 'Gestor Alpha',
      passwordHash: hash,
      roleId: gestorRole.id,
    },
  });

  // 7. Frente de trabalho da Empresa A: sem ela não dá para cadastrar frotas nem veículos.
  // A migração já cria a "Unidade principal" das empresas existentes; o seed cria a das novas.
  const unit =
    (await prisma.unit.findFirst({ where: { tenantId: empA.id, name: 'Unidade principal' } })) ??
    (await prisma.unit.create({ data: { tenantId: empA.id, name: 'Unidade principal' } }));
  await prisma.userUnit.upsert({
    where: { userId_unitId: { userId: gestor.id, unitId: unit.id } },
    update: {},
    create: { userId: gestor.id, unitId: unit.id },
  });

  console.log('Seeding finished successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
