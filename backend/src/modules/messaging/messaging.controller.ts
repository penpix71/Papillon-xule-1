import { Body, Controller, Delete, Get, Headers, Param, Post, UnauthorizedException } from '@nestjs/common';
import { Public, Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { config } from '../../config';
import { Perm } from '../../common/permissions';
import { BroadcastDto, DeliveryDto, SendSmsDto, ShareDto } from './dto';
import { secretsMatch } from '../../common/secret';
import { MessagingService } from './messaging.service';

@Controller('messages')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  @RequirePermissions(Perm.messages.view)
  list(@CurrentActor() actor: Actor) {
    return this.messaging.list(actor);
  }

  @Post('sms')
  @RequirePermissions(Perm.messages.message)
  sms(@CurrentActor() actor: Actor, @Body() dto: SendSmsDto) {
    return this.messaging.sendSms(actor, dto);
  }

  @Post('class/:classId')
  @RequirePermissions(Perm.messages.message)
  broadcast(@CurrentActor() actor: Actor, @Param('classId') classId: string, @Body() dto: BroadcastDto) {
    return this.messaging.broadcastToClass(actor, classId, dto.body);
  }

  @Delete(':id')
  @RequirePermissions(Perm.messages.delete)
  recall(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.messaging.recall(actor, id);
  }

  // The page permission is checked in the service, because it depends on the page named in the body.
  @Post('shares')
  share(@CurrentActor() actor: Actor, @Body() dto: ShareDto) {
    return this.messaging.share(actor, dto);
  }

  @Get('inbox')
  inbox(@CurrentActor() actor: Actor) {
    return this.messaging.inbox(actor);
  }

  // Called by the SMS gateway. Protected by a shared secret, not a user login.
  @Public()
  @Post('callbacks/delivery')
  async delivery(@Headers('x-callback-secret') secret: string | undefined, @Body() dto: DeliveryDto) {
    if (!secretsMatch(secret, config.callbackSecret)) throw new UnauthorizedException('Bad callback secret');
    return this.messaging.deliveryReport(dto.providerRef, dto.status, dto.reason);
  }
}
