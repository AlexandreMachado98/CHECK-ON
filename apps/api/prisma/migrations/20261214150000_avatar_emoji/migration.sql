-- Emoji no lugar da foto de perfil (sem dados sensíveis). As fotos antigas são apagadas pela API ao iniciar.
ALTER TABLE "Employee" ADD COLUMN "avatar" TEXT;
ALTER TABLE "User" ADD COLUMN "avatar" TEXT;
