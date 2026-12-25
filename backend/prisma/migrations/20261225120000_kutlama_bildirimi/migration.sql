-- CreateTable
CREATE TABLE "GreetingPush" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "greetingId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "devices" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GreetingPush_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GreetingPush_userId_greetingId_key" ON "GreetingPush"("userId", "greetingId");

-- AddForeignKey
ALTER TABLE "GreetingPush" ADD CONSTRAINT "GreetingPush_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
