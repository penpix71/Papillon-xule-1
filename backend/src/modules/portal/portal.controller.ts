import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { LinkParentDto, LinkQueryDto, TermQueryDto } from './portal.dto';
import { PortalService } from './portal.service';

@Controller('portal')
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  // The parent's own children. Nothing else in the school is visible through this route.
  @Get('learners')
  @RequirePermissions(Perm.portal.view)
  mine(@CurrentActor() actor: Actor) {
    return this.portal.myLearners(actor);
  }

  @Get('learners/:id')
  @RequirePermissions(Perm.portal.view)
  learner(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Query() q: TermQueryDto) {
    return this.portal.learner(actor, id, q.termId);
  }

  @Get('links')
  @RequirePermissions(Perm.learners.view)
  links(@CurrentActor() actor: Actor, @Query() q: LinkQueryDto) {
    return this.portal.linksFor(actor, q.learnerId);
  }

  @Post('links')
  @RequirePermissions(Perm.learners.edit)
  link(@CurrentActor() actor: Actor, @Body() dto: LinkParentDto) {
    return this.portal.link(actor, dto);
  }

  @Delete('links/:id')
  @RequirePermissions(Perm.learners.edit)
  unlink(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.portal.unlink(actor, id);
  }
}
