import { Module } from '@nestjs/common';
import { SignUpApprovalController } from './sign-up-approval.controller';
import { SignUpApprovalService } from './sign-up-approval.service';

@Module({
  controllers: [SignUpApprovalController],
  providers: [SignUpApprovalService],
  exports: [SignUpApprovalService],
})
export class SignUpApprovalModule {}
