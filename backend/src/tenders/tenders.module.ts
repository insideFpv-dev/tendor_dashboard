import {
  Body, Controller, Delete, ForbiddenException, Get, HttpCode, Module, Param, Patch, Post, Put, Query,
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
  ApplyDto, BidItemsDto, CancelDto, CompetitorsDto, CorrigendumDto, CostDto, FinalDto, MatchingDecisionDto, MatchingOfferDto, PrebidDto, PrebidMinutesDto,
  QualificationDto, QueryDto, QueryReplyDto, QuoteDraftDto, RaDto, ReasonDto, RepresentationDto, ReviewDto, TecSalesDto, TecTechDto,
} from '../flow/flow.dto';
import { FlowService } from '../flow/flow.service';
import { AppDriveDto, BulkOwnerDto, BulkTeamDto, CorrectDto, CoWorkersDto, SetOwnerDto, TechAssigneeDto, UploadDocumentsDto, UpdateBidFieldsDto } from './dto';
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
    const states: string[] = ['OPEN', 'NO_BID', 'WON', 'WON_MATCHED', 'LOST', 'DISQUALIFIED', 'CANCELLED'];
    const n = Number(step);
    return this.tenders.list(u, {
      state: state && states.includes(state) ? state : undefined,
      step: Number.isInteger(n) && n >= 1 && n <= 17 ? n : undefined,
    });
  }

  @Get('counts')
  counts(@CurrentUser() u: AuthUser) {
    return this.tenders.counts(u);
  }

  /** Admin only (checked in the service): record of bids deleted for good. */
  @Get('deleted')
  deleted(@CurrentUser() u: AuthUser) {
    return this.tenders.deletedBids(u);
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

  // Application documents from a Google Drive folder: save the link (fetches at once), or fetch again now
  @Put(':id/app-drive')
  appDrive(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: AppDriveDto) {
    return this.tenders.setAppDrive(id, u, dto.url ?? '');
  }

  @Post(':id/app-drive/fetch')
  @RequirePermissions(P.apply.edit)
  fetchAppDrive(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.tenders.fetchAppDrive(id, u);
  }

  @Get(':id/documents/:docId/link')
  documentLink(
    @Param('id') id: string, @Param('docId') docId: string, @Query('download') download: string | undefined,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tenders.documentLink(id, docId, u, download === '1');
  }

  /** Admin only (checked in the service): delete a bid and its files for good. */
  @Delete(':id')
  deleteTender(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.tenders.deleteTender(id, u);
  }

  @Delete(':id/documents/:docId')
  deleteDocument(@Param('id') id: string, @Param('docId') docId: string, @CurrentUser() u: AuthUser) {
    return this.tenders.deleteDocument(id, docId, u);
  }

  // Correct a finished step, with a reason (kept in the audit log): the "Correct a finished step" switch
  @Patch(':id/correct')
  @HttpCode(204)
  @RequirePermissions(P.actCorrect.view)
  correct(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CorrectDto) {
    return this.tenders.correct(id, u, dto);
  }

  // Bids list: new owner for the selected bids (someone left); can switch that person off too
  @Post('bulk-owner')
  @RequirePermissions(P.actBulk.view)
  bulkOwner(@CurrentUser() u: AuthUser, @Body() dto: BulkOwnerDto) {
    return this.tenders.bulkOwner(u, dto);
  }

  // Bids list: add one team member (co-worker) to the selected bids
  @Post('bulk-team')
  @RequirePermissions(P.actOwner.view)
  bulkTeam(@CurrentUser() u: AuthUser, @Body() dto: BulkTeamDto) {
    return this.tenders.bulkTeam(u, dto);
  }

  // Change the owner / co-workers (on bids the user can see; Sales only sees their own)
  @Patch(':id/owner')
  @RequirePermissions(P.actOwner.view)
  setOwner(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: SetOwnerDto) {
    return this.tenders.setOwner(id, u, dto.ownerId);
  }

  @Put(':id/co-workers')
  @HttpCode(204)
  @RequirePermissions(P.actOwner.view)
  setCoWorkers(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CoWorkersDto) {
    return this.tenders.setCoWorkers(id, u, dto.userIds);
  }

  // Tech Manager: give a Tech desk item to an engineer (or take it back with null)
  @Put(':id/tech-assignee')
  @HttpCode(204)
  @RequirePermissions(P.techAssign.view)
  setTechAssignee(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: TechAssigneeDto) {
    return this.tenders.setTechAssignee(id, u, dto.userId ?? null);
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

  // Standard specs read from the tech specification (range, flight time, payload…): correct or read again
  // Sales or Tech (checked in the service)
  @Put(':id/specs')
  updateSpecs(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() body: Record<string, unknown>) {
    return this.tenders.updateSpecs(id, u, body);
  }

  @Post(':id/specs/read')
  rereadSpecs(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.tenders.rereadSpecs(id, u);
  }

  // ───── The 14 steps (1–10 here; 11–14 in Phase 4). Order and dates are checked in FlowService. ─────

  @Post(':id/submit')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit)
  submit(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    return this.flow.submit(id, u);
  }

  // Tech changes its feasibility decision (after Yes, before applying on GeM)
  @Post(':id/review-edit')
  @HttpCode(204)
  @RequirePermissions(P.techReview.edit)
  reviewEdit(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ReviewDto) {
    return this.flow.reviewEdit(id, u, { ...dto, quick: true });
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

  // Step 4: the quoted price, saved as it is typed (before 'Mark as Applied')
  @Put(':id/quote-draft')
  @HttpCode(204)
  @RequirePermissions(P.apply.edit)
  quoteDraft(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: QuoteDraftDto) {
    return this.flow.quoteDraft(id, u, dto);
  }

  @Post(':id/apply')
  @HttpCode(204)
  @RequirePermissions(P.apply.edit)
  apply(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ApplyDto) {
    return this.flow.apply(id, u, dto);
  }

  // Step 5: the minutes of the pre-bid meeting (MOM), typed in after the meeting
  @Put(':id/prebid-minutes')
  @HttpCode(204)
  @RequirePermissions(P.prebid.edit)
  prebidMinutes(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: PrebidMinutesDto) {
    return this.flow.prebidMinutes(id, u, dto.minutes);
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

  // ───── 16-step additions (brief v2) ─────

  @Put(':id/items')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit)
  items(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: BidItemsDto) {
    return this.flow.items(id, u, dto);
  }

  @Post(':id/corrigenda')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit)
  corrigendum(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CorrigendumDto) {
    return this.flow.corrigendum(id, u, dto);
  }

  @Post(':id/queries')
  @RequirePermissions(P.tecOutcome.edit)
  addQuery(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: QueryDto) {
    return this.flow.addQuery(id, u, dto);
  }

  // Sales replies; Tech can answer technical points too
  @Patch(':id/queries/:queryId')
  @HttpCode(204)
  replyQuery(@Param('id') id: string, @Param('queryId') queryId: string, @CurrentUser() u: AuthUser, @Body() dto: QueryReplyDto) {
    if (![P.tecOutcome.edit, P.techReview.edit].some((p) => u.permissions.includes(p))) throw new ForbiddenException('You do not have permission for this action');
    return this.flow.replyQuery(id, queryId, u, dto);
  }

  @Post(':id/representation')
  @HttpCode(204)
  @RequirePermissions(P.tecOutcome.edit)
  representation(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: RepresentationDto) {
    return this.flow.representation(id, u, dto);
  }

  @Put(':id/ra')
  @HttpCode(204)
  @RequirePermissions(P.finalPrices.edit)
  ra(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: RaDto) {
    return this.flow.ra(id, u, dto);
  }

  @Post(':id/matching-offer')
  @HttpCode(204)
  @RequirePermissions(P.finalPrices.edit)
  matchingOffer(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: MatchingOfferDto) {
    return this.flow.matchingOffer(id, u, dto);
  }

  @Post(':id/matching-offer/decision')
  @HttpCode(204)
  @RequirePermissions(P.finalPrices.edit, P.actMatching.view)
  matchingDecision(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: MatchingDecisionDto) {
    return this.flow.matchingDecision(id, u, dto);
  }

  @Post(':id/no-bid')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit, P.actCancel.view)
  noBid(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: ReasonDto) {
    return this.flow.noBid(id, u, dto);
  }

  // Reopen a no-bid or cancelled tender (same people who can close it)
  @Post(':id/reopen')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit, P.actCancel.view)
  reopen(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: { reason?: string }) {
    return this.flow.reopen(id, u, { reason: typeof dto?.reason === 'string' ? dto.reason.slice(0, 1000) : undefined });
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermissions(P.bidUpload.edit, P.actCancel.view)
  cancel(@Param('id') id: string, @CurrentUser() u: AuthUser, @Body() dto: CancelDto) {
    return this.flow.cancel(id, u, dto);
  }
}

@Module({
  imports: [DocumentsModule, NotificationsModule, RemindersModule],
  controllers: [TendersController],
  providers: [TendersService, FlowService],
  exports: [TendersService],
})
export class TendersModule {}
