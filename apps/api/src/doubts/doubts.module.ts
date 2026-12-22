import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { DoubtsController } from './doubts.controller';
import { DoubtsService } from './doubts.service';

// DoubtsService exported for the agent's send_to_teacher tool (apps/api/src/agent).
@Module({ imports: [PaymentsModule], controllers: [DoubtsController], providers: [DoubtsService], exports: [DoubtsService] })
export class DoubtsModule {}
