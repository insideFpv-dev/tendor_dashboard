import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module';
import { DocumentsModule } from './documents/documents.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { MailModule } from './mail/mail.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { FinalBomModule } from './orders/final-bom.module';
import { PrismaModule } from './prisma/prisma.module';
import { CompanyEmployeeDocsModule } from './records/company-employee-docs.module';
import { DailySummaryModule } from './summary/daily-summary.module';
import { ImportsModule } from './imports/imports.module';
import { RecordsModule } from './records/records.module';
import { RemindersModule } from './reminders/reminders.module';
import { TendersModule } from './tenders/tenders.module';
import { UsersModule } from './users/users.module';
import { WorkModule } from './work/work.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    PrismaModule,
    MailModule,
    AuthModule,
    UsersModule,
    DocumentsModule,
    NotificationsModule,
    RemindersModule,
    IntegrationsModule,
    TendersModule,
    RecordsModule,
    CompanyEmployeeDocsModule,
    DailySummaryModule,
    ImportsModule,
    OrdersModule,
    FinalBomModule,
    WorkModule,
  ],
})
export class AppModule {}
