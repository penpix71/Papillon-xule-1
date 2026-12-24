import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { config } from './config';
import { AuditModule } from './common/audit/audit.module';
import { DatabaseBootstrap } from './common/database.bootstrap';
import { AuthGuard, PermissionsGuard } from './common/guards';
import { AccessModule } from './common/access/access.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { SchoolModule } from './modules/school/school.module';
import { LearnersModule } from './modules/learners/learners.module';
import { AdmissionsModule } from './modules/admissions/admissions.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AssessmentsModule } from './modules/assessments/assessments.module';
import { ResultsModule } from './modules/results/results.module';
import { FeesModule } from './modules/fees/fees.module';
import { FinanceModule } from './modules/finance/finance.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { SyncModule } from './modules/sync/sync.module';
import { PlatformModule } from './modules/platform/platform.module';
import { BillingModule } from './modules/billing/billing.module';
import { TimetableModule } from './modules/timetable/timetable.module';
import { LessonsModule } from './modules/lessons/lessons.module';
import { CbcModule } from './modules/cbc/cbc.module';
import { UnebModule } from './modules/uneb/uneb.module';
import { DisciplineModule } from './modules/discipline/discipline.module';
import { CounsellingModule } from './modules/counselling/counselling.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { HrModule } from './modules/hr/hr.module';
import { BoardingModule } from './modules/boarding/boarding.module';
import { SickbayModule } from './modules/sickbay/sickbay.module';
import { TransportModule } from './modules/transport/transport.module';
import { FeedingModule } from './modules/feeding/feeding.module';
import { LibraryModule } from './modules/library/library.module';
import { LabModule } from './modules/lab/lab.module';
import { StoreModule } from './modules/store/store.module';
import { SportsModule } from './modules/sports/sports.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { PortalModule } from './modules/portal/portal.module';
import { TermReportsModule } from './modules/termreports/termreports.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      ...config.db,
      autoLoadEntities: true,
      logging: false,
    }),
    JwtModule.register({ global: true, secret: config.jwtSecret, signOptions: { expiresIn: config.jwtTtl } }),
    ScheduleModule.forRoot(),
    AuditModule,
    AccessModule,
    AuthModule,
    UsersModule,
    SchoolModule,
    LearnersModule,
    AdmissionsModule,
    AttendanceModule,
    AssessmentsModule,
    ResultsModule,
    FeesModule,
    FinanceModule,
    MessagingModule,
    DashboardModule,
    SyncModule,
    PlatformModule,
    BillingModule,
    TimetableModule,
    LessonsModule,
    CbcModule,
    UnebModule,
    DisciplineModule,
    CounsellingModule,
    PayrollModule,
    HrModule,
    BoardingModule,
    SickbayModule,
    TransportModule,
    FeedingModule,
    LibraryModule,
    LabModule,
    StoreModule,
    SportsModule,
    AnalyticsModule,
    PortalModule,
    TermReportsModule,
  ],
  providers: [
    DatabaseBootstrap,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
