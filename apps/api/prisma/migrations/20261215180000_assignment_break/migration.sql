-- Horário de almoço (intervalo para refeição) do dia da escala: "11:00" e "12:00".
ALTER TABLE "Assignment" ADD COLUMN "breakStart" TEXT;
ALTER TABLE "Assignment" ADD COLUMN "breakEnd" TEXT;
