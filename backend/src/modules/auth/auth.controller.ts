import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { Actor, AllowWhileMustChange, CurrentActor, Public } from '../../common/decorators';
import { ChangePasswordDto, LoginDto, ResetConfirmDto, ResetRequestDto, SignupDto } from '../users/dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.email, dto.password, req.ip ?? null);
  }

  @Public()
  @Post('signup')
  signup(@Body() dto: SignupDto, @Req() req: Request) {
    return this.auth.signup(dto, req.ip ?? null);
  }

  @AllowWhileMustChange()
  @Get('me')
  me(@CurrentActor() actor: Actor) {
    return this.auth.me(actor);
  }

  @AllowWhileMustChange()
  @Post('change-password')
  changePassword(@CurrentActor() actor: Actor, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(actor, dto.currentPassword, dto.newPassword);
  }

  @Public()
  @Post('password-reset/request')
  requestReset(@Body() dto: ResetRequestDto) {
    return this.auth.requestReset(dto.email);
  }

  @Public()
  @Post('password-reset/confirm')
  confirmReset(@Body() dto: ResetConfirmDto) {
    return this.auth.confirmReset(dto.email, dto.code, dto.newPassword);
  }
}
