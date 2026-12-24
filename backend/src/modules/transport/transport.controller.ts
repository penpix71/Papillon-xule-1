import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { ReleaseRiderDto, RiderDto, RouteDto, RouteMessageDto, RouteShareDto, StopDto, UpdateRouteDto, UpdateStopDto } from './dto';
import { TransportService } from './transport.service';

@Controller('transport')
export class TransportController {
  constructor(private readonly transport: TransportService) {}

  // ---- routes and stops ----

  @Get('routes')
  @RequirePermissions(Perm.transport.view)
  routes(@CurrentActor() actor: Actor, @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string) {
    return this.transport.listRoutes(actor, termId);
  }

  @Post('routes')
  @RequirePermissions(Perm.transport.edit)
  createRoute(@CurrentActor() actor: Actor, @Body() dto: RouteDto) {
    return this.transport.createRoute(actor, dto);
  }

  @Patch('routes/:id')
  @RequirePermissions(Perm.transport.edit)
  updateRoute(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRouteDto) {
    return this.transport.updateRoute(actor, id, dto);
  }

  @Post('routes/:id/stops')
  @RequirePermissions(Perm.transport.edit)
  addStop(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StopDto) {
    return this.transport.addStop(actor, id, dto);
  }

  @Patch('stops/:id')
  @RequirePermissions(Perm.transport.edit)
  updateStop(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStopDto) {
    return this.transport.updateStop(actor, id, dto);
  }

  // ---- riders ----

  // Declared before the riders' ':id' routes so the path is not read as an id.
  @Get('riders/export.csv')
  @RequirePermissions(Perm.transport.save)
  @UseGuards(PrintFreezeGuard)
  async ridersCsv(@CurrentActor() actor: Actor, @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string): Promise<StreamableFile> {
    const csv = await this.transport.ridersCsv(actor, termId);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="transport-riders.csv"' });
  }

  @Get('riders')
  @RequirePermissions(Perm.transport.view)
  riders(
    @CurrentActor() actor: Actor,
    @Query('routeId', new ParseUUIDPipe({ optional: true })) routeId?: string,
    @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string,
    @Query('includeReleased') includeReleased?: string,
  ) {
    return this.transport.listRiders(actor, { routeId, termId, includeReleased: includeReleased === 'true' });
  }

  @Post('riders')
  @RequirePermissions(Perm.transport.edit)
  assign(@CurrentActor() actor: Actor, @Body() dto: RiderDto) {
    return this.transport.assignRider(actor, dto);
  }

  @Post('riders/:id/release')
  @RequirePermissions(Perm.transport.edit)
  release(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReleaseRiderDto) {
    return this.transport.releaseRider(actor, id, dto);
  }

  // ---- print, message, share ----

  @Get('routes/:id/manifest')
  @RequirePermissions(Perm.transport.print)
  @UseGuards(PrintFreezeGuard)
  async manifest(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string,
  ): Promise<StreamableFile> {
    const buf = await this.transport.manifestPdf(actor, id, termId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="manifest-${id}.pdf"` });
  }

  @Post('routes/:id/notify')
  @RequirePermissions(Perm.transport.message)
  notify(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RouteMessageDto) {
    return this.transport.messageRoute(actor, id, dto);
  }

  @Post('routes/:id/share')
  @RequirePermissions(Perm.transport.share)
  share(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RouteShareDto) {
    return this.transport.shareRoute(actor, id, dto);
  }
}
