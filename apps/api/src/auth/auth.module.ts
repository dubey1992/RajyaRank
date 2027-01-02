import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { StudentSignInService } from './student-sign-in.service';
import { OtpService } from './otp.service';
import { SmsLimitsService } from './sms-limits.service';
import { MfaService } from './mfa.service';
import { SessionService } from './session.service';
import { TrustedDeviceService } from './trusted-device.service';
import { TokenService } from './token.service';
import { SignUpApprovalModule } from '../sign-up-approval/sign-up-approval.module';

@Module({
  imports: [JwtModule.register({}), SignUpApprovalModule],
  controllers: [AuthController],
  providers: [AuthService, StudentSignInService, OtpService, SmsLimitsService, MfaService, SessionService, TrustedDeviceService, TokenService],
  exports: [AuthService, OtpService, MfaService, SessionService, TrustedDeviceService, TokenService],
})
export class AuthModule {}
