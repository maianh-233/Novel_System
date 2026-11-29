-- AlterEnum
ALTER TYPE "AssignmentKind" ADD VALUE 'practice';

-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "minPercent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "practiceType" "QuestionType";
