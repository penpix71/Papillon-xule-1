import { Body, Controller, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { LibraryService } from './library.service';
import { CreateBookDto, IssueDto, OverdueMessageDto, ReturnDto, ShareRecordDto, UpdateBookDto } from './dto';

@Controller('library')
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('books')
  @RequirePermissions(Perm.library.view)
  books(@CurrentActor() actor: Actor, @Query('q') q?: string) {
    return this.library.listBooks(actor, q);
  }

  @Post('books')
  @RequirePermissions(Perm.library.edit)
  createBook(@CurrentActor() actor: Actor, @Body() dto: CreateBookDto) {
    return this.library.createBook(actor, dto);
  }

  // Declared before 'books/:id' routes so the path is not read as a book id.
  @Get('books/export.csv')
  @RequirePermissions(Perm.library.save)
  @UseGuards(PrintFreezeGuard)
  async exportBooks(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const csv = await this.library.exportBooksCsv(actor);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="library-books.csv"' });
  }

  @Patch('books/:id')
  @RequirePermissions(Perm.library.edit)
  updateBook(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateBookDto) {
    return this.library.updateBook(actor, id, dto);
  }

  @Post('books/:id/share')
  @RequirePermissions(Perm.library.share)
  shareBook(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ShareRecordDto) {
    return this.library.shareBook(actor, id, dto);
  }

  @Get('borrowers')
  @RequirePermissions(Perm.library.view)
  borrowers(@CurrentActor() actor: Actor, @Query('q') q?: string) {
    return this.library.borrowers(actor, q ?? '');
  }

  @Get('loans')
  @RequirePermissions(Perm.library.view)
  loans(@CurrentActor() actor: Actor, @Query('status') status?: string, @Query('overdue') overdue?: string) {
    return this.library.listLoans(actor, { status, overdue: overdue === 'true' });
  }

  @Post('loans')
  @RequirePermissions(Perm.library.issue)
  issue(@CurrentActor() actor: Actor, @Body() dto: IssueDto) {
    return this.library.issue(actor, dto);
  }

  @Post('loans/:id/return')
  @RequirePermissions(Perm.library.issue)
  returnLoan(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReturnDto) {
    return this.library.returnLoan(actor, id, dto);
  }

  @Post('overdue/message')
  @RequirePermissions(Perm.library.message)
  remind(@CurrentActor() actor: Actor, @Body() dto: OverdueMessageDto) {
    return this.library.sendOverdueReminders(actor, dto);
  }

  @Get('overdue.pdf')
  @RequirePermissions(Perm.library.print)
  @UseGuards(PrintFreezeGuard)
  async overduePdf(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const buf = await this.library.overduePdf(actor);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="overdue-library-books.pdf"' });
  }
}
