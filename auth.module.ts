import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PasswordResetToken, RoleAssignment, User } from '../users/user.entities';
import { UsersModule } from '../users/users.module';
import { School } from '../school/school.entities';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';

@Module({
  imports: [TypeOrmModule.forFeature([User, RoleAssignment, PasswordResetToken, School]), UsersModule],
  providers: [AuthService],
  controllers: [AuthController],
})
export class AuthModule {}
