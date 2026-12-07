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
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one spec requirement' }) @ArrayMaxSize(300)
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
export class CostDto {
  @IsNumber() @Min(1) @Max(MAX_RUPEES) costPrice!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BomLineDto)
  items?: BomLineDto[];
}

// Step 4 · Apply on GeM (documents are uploaded separately as "BID_SUBMISSION")
export class ApplyDto {
  @IsNumber() @Min(1) @Max(MAX_RUPEES) quotedPrice!: number;
}

// Step 5 · Pre-bid (optional): attending, not attending, or there is no pre-bid
export class PrebidDto {
  @IsIn(['attending', 'not_attending', 'no_prebid']) kind!: 'attending' | 'not_attending' | 'no_prebid';
  @ValidateIf((o) => o.kind !== 'no_prebid') @IsDateString() prebidDateTime?: string;
  @ValidateIf((o) => o.kind !== 'no_prebid') @PlaceText() prebidVenue?: string;
  @ValidateIf((o) => o.kind === 'not_attending') @RequiredText(1000) reason?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) attendeeIds?: string[];
  @Names() otherAttendees?: string[];
}

// Step 6 · TEC team, Sales half: date, place, project manager, Sales attendees
export class TecSalesDto {
  @IsDateString() tecDateTime!: string;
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
  @IsArray() @ValidateNested({ each: true }) @Type(() => QualifiedRowDto) bidders!: QualifiedRowDto[];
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
export class ReasonDto {
  @RequiredText(1000) reason!: string;
}
