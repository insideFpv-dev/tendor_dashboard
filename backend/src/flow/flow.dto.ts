import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString,
  Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { PlaceText, RequiredText } from '../common/validation';

const MAX_RUPEES = 10_000_000_000_000;
/** Names of people who aren't employees (typed in) */
const Names = () => applyDecorators(IsOptional(), IsArray(), IsString({ each: true }), MaxLength(80, { each: true }));

// Step 2 · Can we do it? One row per spec requirement, then the decision
export class SpecRowDto {
  @RequiredText(1000) text!: string;
  @IsIn(['MET', 'NOT_MET', 'DEVIATION']) result!: 'MET' | 'NOT_MET' | 'DEVIATION';
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class ReviewDto {
  // Quick decision from the Bids list (✓ / ✗): keeps the spec rows already entered, if any
  @IsOptional() @IsBoolean() quick?: boolean;

  @ValidateIf((o) => !o.quick)
  @IsArray() @ArrayMinSize(1, { message: 'Add at Least One Spec Requirement' }) @ArrayMaxSize(300)
  @ValidateNested({ each: true }) @Type(() => SpecRowDto)
  requirements!: SpecRowDto[];

  @IsIn(['YES', 'NO', 'ON_HOLD']) decision!: 'YES' | 'NO' | 'ON_HOLD';

  @ValidateIf((o) => o.decision !== 'YES') @RequiredText(1000) reason?: string;

  // On hold: when to look again (defaults to +3 days)
  @IsOptional() @IsDateString() reviewOn?: string;
}

// Step 3 · Cost price (and BOM)
export class BomLineDto {
  @RequiredText(300) description!: string;
  @IsOptional() @IsString() @MaxLength(120) make?: string;
  @IsInt() @Min(1) @Max(1_000_000) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(MAX_RUPEES) unitCost?: number;
}
/** Price per unit for one bid item (cost at step 3, quoted at step 4) */
export class ItemPriceDto {
  @IsString() itemId!: string;
  @IsNumber() @Min(0) @Max(MAX_RUPEES) perUnit!: number;
}
export class CostDto {
  // With bid items: the cost per unit of each (the total is worked out); without: the total
  @ValidateIf((o) => !o.prices?.length) @IsNumber() @Min(1) @Max(MAX_RUPEES) costPrice?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ItemPriceDto) prices?: ItemPriceDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BomLineDto)
  items?: BomLineDto[];
}

// Step 4 · Apply on GeM (documents are uploaded separately as "BID_SUBMISSION")
export class ApplyDto {
  @ValidateIf((o) => !o.prices?.length) @IsNumber() @Min(1) @Max(MAX_RUPEES) quotedPrice?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ItemPriceDto) prices?: ItemPriceDto[];
}

// Step 4 · the quoted price saved as a draft while Sales types it (no checks on documents)
export class QuoteDraftDto {
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) quotedPrice?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ItemPriceDto) prices?: ItemPriceDto[];
}

// Step 5 · Pre-bid (optional): attending, not attending, or there is no pre-bid
export class PrebidDto {
  @IsIn(['attending', 'not_attending', 'no_prebid']) kind!: 'attending' | 'not_attending' | 'no_prebid';
  @ValidateIf((o) => o.kind !== 'no_prebid') @IsDateString() prebidDateTime?: string;
  @ValidateIf((o) => o.kind !== 'no_prebid') @PlaceText() prebidVenue?: string;
  @ValidateIf((o) => o.kind === 'not_attending') @RequiredText(1000) reason?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) attendeeIds?: string[];
  @Names() otherAttendees?: string[];
  @IsOptional() @IsString() @MaxLength(10000) minutes?: string; // MOM, typed in (attending only; can come later)
}

/** The minutes of the pre-bid meeting, typed in after the meeting */
export class PrebidMinutesDto {
  @IsString() @MaxLength(10000) minutes!: string;
}

// Step 6 · TEC team, Sales half: date, place, project manager, Sales attendees
export class TecSalesDto {
  @IsDateString() tecDateTime!: string; // first day of the TEC (date only)
  @IsOptional() @IsDateString() tecDateTo?: string; // last day; defaults to the first
  @PlaceText() tecVenue!: string;
  @IsString() projectManagerId!: string;
  @IsArray() @IsString({ each: true }) salesAttendeeIds!: string[];
  @Names() otherSalesAttendees?: string[];
}

// Step 6 · TEC team, Tech half: Tech attendees
export class TecTechDto {
  @IsArray() @IsString({ each: true }) techAttendeeIds!: string[];
  @Names() otherTechAttendees?: string[];
}

// Step 7 · Competitors taking part: picked from the list, or a new name (needs Competitors Edit)
export class CompetitorPickDto {
  @IsOptional() @IsString() competitorId?: string;
  @ValidateIf((o) => !o.competitorId) @RequiredText(150) name?: string;
}
export class CompetitorsDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CompetitorPickDto)
  competitors!: CompetitorPickDto[];
}

// Step 8 · Who qualified (incl. us)
export class QualifiedRowDto {
  @IsString() competitorId!: string;
  @IsBoolean() qualified!: boolean;
}
export class QualificationDto {
  @IsBoolean() weQualified!: boolean;
  @ValidateIf((o) => o.weQualified === false) @RequiredText(1000) disqualifyReason?: string;
  // Disqualified: the representation deadline shown on GeM keeps the bid open; none means it stands
  @IsOptional() @IsDateString() representationDeadline?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => QualifiedRowDto) bidders!: QualifiedRowDto[];
}

/** Step 8: the representation against a disqualification */
export class RepresentationDto {
  @IsOptional() @IsDateString() filedOn?: string;
  @IsIn(['PENDING', 'ACCEPTED', 'REJECTED', 'NOT_FILED']) outcome!: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'NOT_FILED';
}

/** Step 8: a query from the buyer, and our reply */
export class QueryDto {
  @IsDateString() receivedAt!: string;
  @RequiredText(2000) question!: string;
  @IsOptional() @IsDateString() replyDue?: string; // default: 2 days after receipt
  @IsOptional() @IsString() ownerId?: string;
}
export class QueryReplyDto {
  @RequiredText(4000) reply!: string;
  @IsOptional() @IsDateString() repliedAt?: string;
}

/** Step 9: the reverse auction */
export class RaDto {
  @IsOptional() @IsDateString() at?: string;
  @IsOptional() @IsBoolean() madeRa?: boolean;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) startPrice?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) finalPrice?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) closingRank?: number;
}

/** Step 10: a matching offer as L2/L3 (MSE or Make in India Class-1 purchase preference) */
export class MatchingOfferDto {
  @IsDateString() receivedOn!: string;
  @IsIn(['MSE', 'MII_CLASS1']) preference!: 'MSE' | 'MII_CLASS1';
  @IsNumber() @Min(1) @Max(MAX_RUPEES) priceToMatch!: number;
  @IsDateString() respondBy!: string;
}
export class MatchingDecisionDto {
  @IsIn(['ACCEPT', 'DECLINE']) decision!: 'ACCEPT' | 'DECLINE';
  @ValidateIf((o) => o.decision === 'ACCEPT') @IsInt() @Min(1) @Max(10_000_000) quantityAwarded?: number;
}

/** A change to the bid on GeM */
export class CorrigendumDto {
  @IsDateString() issuedOn!: string;
  @RequiredText(2000) summary!: string;
  @IsOptional() @IsDateString() newBidEnd?: string;
  @IsOptional() @IsDateString() newBidOpening?: string;
  @IsOptional() @IsBoolean() specChanged?: boolean;
}

/** Step 1: the items on the bid (one row each) */
export class BidItemDto {
  @IsOptional() @IsString() id?: string;
  @RequiredText(300) item!: string;
  @IsOptional() @IsString() @MaxLength(20) unit?: string;
  @IsInt() @Min(1) @Max(10_000_000) qty!: number;
}
export class BidItemsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => BidItemDto) items!: BidItemDto[];
}

// Step 9 · Final bidding: a final price per bidder (incl. us); step 10 follows from L1
export class FinalRowDto {
  @IsString() competitorId!: string;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) finalPrice?: number;
}
export class FinalDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => FinalRowDto) bidders!: FinalRowDto[];
}

// Close a tender early
export const NO_BID_CATEGORIES = ['NOT_FEASIBLE', 'LOW_MARGIN', 'ELIGIBILITY', 'TIMELINE', 'OTHER'] as const;
export class ReasonDto {
  @RequiredText(1000) reason!: string;
  @IsOptional() @IsIn(NO_BID_CATEGORIES) category?: (typeof NO_BID_CATEGORIES)[number];
}
/** Cancelled by buyer: a final status, not a loss */
export class CancelDto {
  @RequiredText(1000) reason!: string;
  @IsOptional() @IsDateString() cancelledOn?: string;
}
