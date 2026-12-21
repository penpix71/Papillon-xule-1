import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { Request } from 'express';
import { PlatformRoute, Public } from '../../common/decorators';
import { GraceDto, SubscriptionPaymentDto, SubscriptionTermsDto } from '../billing/billing.dto';
import { CreateSchoolDto, PlatformLoginDto, SupportNoteDto, UpdateSchoolDto } from './platform.dto';
import { PlatformService } from './platform.service';

// The guard sets req.platform on every platform route.
type PlatformRequest = Request & { platform: { adminId: string; name: string } };

@Controller('platform')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Public()
  @Post('login')
  login(@Body() dto: PlatformLoginDto) {
    return this.platform.login(dto);
  }

  @PlatformRoute()
  @Get('me')
  me(@Req() req: PlatformRequest) {
    return this.platform.me(req.platform.adminId);
  }

  @PlatformRoute()
  @Get('schools')
  schools() {
    return this.platform.listSchools();
  }

  @PlatformRoute()
  @Post('schools')
  createSchool(@Body() dto: CreateSchoolDto, @Req() req: PlatformRequest) {
    return this.platform.createSchool(req.platform.adminId, dto, req.ip ?? null);
  }

  @PlatformRoute()
  @Get('schools/:id')
  school(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.schoolDetail(id);
  }

  @PlatformRoute()
  @Patch('schools/:id')
  updateSchool(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSchoolDto, @Req() req: PlatformRequest) {
    return this.platform.updateSchool(req.platform.adminId, id, dto, req.ip ?? null);
  }

  @PlatformRoute()
  @Post('schools/:id/admin-password')
  resetAdminPassword(@Param('id', ParseUUIDPipe) id: string, @Req() req: PlatformRequest) {
    return this.platform.resetAdminPassword(req.platform.adminId, id, req.ip ?? null);
  }

  @PlatformRoute()
  @Put('schools/:id/subscription')
  setSubscription(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SubscriptionTermsDto, @Req() req: PlatformRequest) {
    return this.platform.setSubscription(req.platform.adminId, id, dto, req.ip ?? null);
  }

  @PlatformRoute()
  @Post('schools/:id/payments')
  recordPayment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SubscriptionPaymentDto, @Req() req: PlatformRequest) {
    return this.platform.recordPayment(req.platform.adminId, id, dto, req.ip ?? null);
  }

  @PlatformRoute()
  @Put('schools/:id/grace')
  setGrace(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GraceDto, @Req() req: PlatformRequest) {
    return this.platform.setGrace(req.platform.adminId, id, dto, req.ip ?? null);
  }

  @PlatformRoute()
  @Post('schools/:id/notes')
  addNote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupportNoteDto, @Req() req: PlatformRequest) {
    return this.platform.addNote(req.platform.adminId, id, dto, req.ip ?? null);
  }
}
