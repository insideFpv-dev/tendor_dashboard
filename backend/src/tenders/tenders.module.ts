import {
  Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query,
  UploadedFile, UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { MAX_FILES_PER_UPLOAD } from '../documents/document-rules';
import { TenderStatus } from '@prisma/client';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { DocumentsModule } from '../documents/documents.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RemindersModule } from '../reminders/reminders.module';
import {
  BidPrepDto, CorrectDto, CostingDto, OrderDto, QuotationDto, ResultDto,
  SetOwnerDto, TeamDto, UploadDocumentsDto, TecAttendeesDto, TecResultDto, TechDecisionDto, UpdateBidFieldsDto,
} from './dto';
import { TendersService } from './tenders.service';

const PDF_LIMIT = { limits: { fileSize: 25 * 1024 * 1024 } };

@Controller('tenders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TendersController {
  constructor(private tenders: TendersService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query('status') status?: TenderStatus) {
    return this.tenders.list(u, status);
  }

  @Get('counts')
  @RequirePermissions(P.tenders.view)
  counts() {
    return this.tenders.counts();
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.tenders.get(id, u);
  }

  // Documents: several at once (bid documents after Tech Yes, TEC documents at the TEC).
  // Permission is checked per document type in the service.
  @Post(':id/documents')
  @UseInterceptors(FilesInterceptor('files', MAX_FILES_PER_UPLOAD, PDF_LIMIT))
  uploadDocuments(
    @Param('id') id: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: UploadDocumentsDto,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    return this.tenders.uploadDocuments(id, u, dto.type, files, dto.titles());
  }

  @Get(':id/documents/:docId/link')
  documentLink(
    @Param('id') id: string, @Param('docId') docId: string, @Query('download') download: string | undefined,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tenders.documentLink(id, docId, u, download === '1');
  }

  @Delete(':id/documents/:docId')
  deleteDocument(@Param('id') id: string, @Param('docId') docId: string, @CurrentUser() u: AuthUser) {
    return this.tenders.deleteDocument(id, docId, u);
  }

  // Admin: correct a finished step, with a reason (kept in the audit log)
  @Patch(':id/correct')
  @HttpCode(204)
  correct(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CorrectDto) {
    return this.tenders.correct(id, u, dto);
  }

  // Admin: reassign the owner
  @Patch(':id/owner')
  @RequirePermissions(P.users.edit)
  setOwner(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: SetOwnerDto) {
    return this.tenders.setOwner(id, u, dto.ownerId);
  }

  // Stage 1
  @Post()
  @RequirePermissions(P.bidUpload.edit)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'bidDocument', maxCount: 1 }, { name: 'techSpec', maxCount: 1 }], PDF_LIMIT))
  create(
    @CurrentUser() u: AuthUser,
    @UploadedFiles() files: { bidDocument?: Express.Multer.File[]; techSpec?: Express.Multer.File[] },
  ) {
    return this.tenders.createFromUpload(u, files.bidDocument?.[0]!, files.techSpec?.[0]!);
  }

  @Patch(':id')
  @RequirePermissions(P.bidUpload.edit)
  updateDraft(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: UpdateBidFieldsDto) {
    return this.tenders.updateDraft(id, u, dto);
  }

  @Post(':id/send-to-tech')
  @RequirePermissions(P.bidUpload.edit)
  sendToTech(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.tenders.sendToTech(id, u);
  }

  // Stage 2
  @Post(':id/tech-decision')
  @RequirePermissions(P.techReview.edit)
  techDecision(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TechDecisionDto) {
    return this.tenders.techDecision(id, u, dto);
  }

  // Stage 3
  @Post(':id/bid-prep')
  @RequirePermissions(P.bidPrep.edit)
  bidPrep(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: BidPrepDto) {
    return this.tenders.bidPrep(id, u, dto);
  }

  // Stage 4
  @Post(':id/quotation')
  @RequirePermissions(P.quotation.edit)
  quotation(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: QuotationDto) {
    return this.tenders.quotation(id, u, dto);
  }

  // Stage 5
  @Post(':id/costing')
  @RequirePermissions(P.costing.edit)
  costing(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CostingDto) {
    return this.tenders.costing(id, u, dto);
  }

  // Stage 6
  @Post(':id/team')
  @RequirePermissions(P.team.edit)
  team(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TeamDto) {
    return this.tenders.team(id, u, dto);
  }

  // Stage 7a: Sales TEC attendees (can be saved again while the tender is at TEC)
  @Post(':id/tec-attendees')
  @RequirePermissions(P.tec.edit)
  tecAttendees(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TecAttendeesDto) {
    return this.tenders.tecAttendees(id, u, dto);
  }

  // Stage 7b: TEC result (who qualified)
  @Post(':id/tec-result')
  @RequirePermissions(P.tecOutcome.edit)
  tecResult(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TecResultDto) {
    return this.tenders.tecResult(id, u, dto);
  }

  // Stage 8: final prices
  @Post(':id/result')
  @RequirePermissions(P.finalPrices.edit)
  result(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ResultDto) {
    return this.tenders.result(id, u, dto);
  }

  // Stage 9
  @Post(':id/order')
  @RequirePermissions(P.orders.edit)
  @UseInterceptors(FileInterceptor('orderDocument', PDF_LIMIT))
  order(
    @Param('id') id: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: OrderDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.tenders.order(id, u, dto, file);
  }
}

@Module({
  imports: [DocumentsModule, NotificationsModule, RemindersModule],
  controllers: [TendersController],
  providers: [TendersService],
})
export class TendersModule {}
