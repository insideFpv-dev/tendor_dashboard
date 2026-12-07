import {
  Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Query,
  UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { TenderState } from '@prisma/client';
import { MAX_FILES_PER_UPLOAD } from '../documents/document-rules';
import { AuthUser, CurrentUser, JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../auth/guards';
import { P } from '../auth/permissions';
import { DocumentsModule } from '../documents/documents.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RemindersModule } from '../reminders/reminders.module';
import {
  ApplyDto, CompetitorsDto, CostDto, FinalDto, PrebidDto, QualificationDto, ReasonDto, ReviewDto, TecSalesDto, TecTechDto,
} from '../flow/flow.dto';
import { FlowService } from '../flow/flow.service';
import { CorrectDto, SetOwnerDto, UploadDocumentsDto, UpdateBidFieldsDto } from './dto';
import { TendersService } from './tenders.service';

const PDF_LIMIT = { limits: { fileSize: 25 * 1024 * 1024 } };

@Controller('tenders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TendersController {
  constructor(private tenders: TendersService, private flow: FlowService) {}

  @Get()
  list(
    @CurrentUser() u: AuthUser,
    @Query('state') state?: TenderState,
    @Query('step') step?: string,
  ) {
    // Both filters are optional; anything unknown is ignored rather than refused
    const states: string[] = ['OPEN', 'NO_BID', 'WON', 'LOST', 'CANCELLED'];
    const n = Number(step);
    return this.tenders.list(u, {
      state: state && states.includes(state) ? state : undefined,
      step: Number.isInteger(n) && n >= 1 && n <= 14 ? n : undefined,
    });
  }

  @Get('counts')
  counts(@CurrentUser() u: AuthUser) {
    return this.tenders.counts(u);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.tenders.get(id, u);
  }

  // Documents: several at once (application documents from step 4, TEC documents from step 6).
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

  // Step 1: upload the bid PDF and tech spec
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

  // ───── The 14 steps (1–10 here; 11–14 in Phase 4). Order and dates are checked in FlowService. ─────

  @Post(':id/submit')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit)
  submit(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.flow.submit(id, u);
  }

  @Post(':id/review')
  @HttpCode(204)
  @RequirePermissions(P.techReview.edit)
  review(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ReviewDto) {
    return this.flow.review(id, u, dto);
  }

  @Post(':id/cost')
  @HttpCode(204)
  @RequirePermissions(P.costing.edit)
  cost(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CostDto) {
    return this.flow.cost(id, u, dto);
  }

  @Post(':id/apply')
  @HttpCode(204)
  @RequirePermissions(P.apply.edit)
  apply(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ApplyDto) {
    return this.flow.apply(id, u, dto);
  }

  @Post(':id/prebid')
  @HttpCode(204)
  @RequirePermissions(P.prebid.edit)
  prebid(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: PrebidDto) {
    return this.flow.prebid(id, u, dto);
  }

  @Post(':id/tec-sales')
  @HttpCode(204)
  @RequirePermissions(P.tecTeam.edit)
  tecSales(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TecSalesDto) {
    return this.flow.tecSales(id, u, dto);
  }

  @Post(':id/tec-tech')
  @HttpCode(204)
  @RequirePermissions(P.tecTech.edit)
  tecTech(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TecTechDto) {
    return this.flow.tecTech(id, u, dto);
  }

  @Post(':id/competitors')
  @HttpCode(204)
  @RequirePermissions(P.tecCompetitors.edit)
  competitors(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CompetitorsDto) {
    return this.flow.competitors(id, u, dto);
  }

  @Post(':id/qualification')
  @HttpCode(204)
  @RequirePermissions(P.tecOutcome.edit)
  qualification(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: QualificationDto) {
    return this.flow.qualification(id, u, dto);
  }

  @Post(':id/final')
  @RequirePermissions(P.finalPrices.edit)
  final(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: FinalDto) {
    return this.flow.final(id, u, dto);
  }

  @Post(':id/no-bid')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit)
  noBid(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ReasonDto) {
    return this.flow.noBid(id, u, dto);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit)
  cancel(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ReasonDto) {
    return this.flow.cancel(id, u, dto);
  }
}

@Module({
  imports: [DocumentsModule, NotificationsModule, RemindersModule],
  controllers: [TendersController],
  providers: [TendersService, FlowService],
})
export class TendersModule {}
