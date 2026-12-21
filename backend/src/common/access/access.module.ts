import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessController } from './access.controller';
import { AccessService } from './access.service';
import { RoleGrant } from './role-grant.entity';

// Global so the auth guard can resolve permissions on every request.
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([RoleGrant])],
  providers: [AccessService],
  controllers: [AccessController],
  exports: [AccessService, TypeOrmModule],
})
export class AccessModule {}
