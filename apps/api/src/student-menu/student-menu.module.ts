import { Global, Module } from '@nestjs/common';
import { StudentMenuGridController } from './student-menu.controller';
import { StudentMenuGridService } from './student-menu.service';

@Global()
@Module({
  controllers: [StudentMenuGridController],
  providers: [StudentMenuGridService],
  exports: [StudentMenuGridService],
})
export class StudentMenuModule {}
