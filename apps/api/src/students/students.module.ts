import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StudentsController } from './students.controller';
import { StudentsService } from './students.service';
import { StudentConsentController } from './student-consent.controller';
import { StudentConsentService } from './student-consent.service';

@Module({
  imports: [AuthModule], // for SessionService
  controllers: [StudentsController, StudentConsentController],
  providers: [StudentsService, StudentConsentService],
  exports: [StudentsService],
})
export class StudentsModule {}
