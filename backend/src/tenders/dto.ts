import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

// Stage 1 — Sales corrects extracted fields before sending to Tech
export class UpdateBidFieldsDto {
  @IsOptional() @IsString() bidNo?: string;
  @IsOptional() @IsDateString() bidReleaseDate?: string;
  @IsOptional() @IsDateString() bidEndDate?: string;
  @IsOptional() @IsInt() quantity?: number;
  @IsOptional() @IsString() itemCategory?: string;
  @IsOptional() @IsNumber() emdAmount?: number;
  @IsOptional() @IsNumber() epbgPercent?: number;
  @IsOptional() @IsInt() epbgDuration?: number;
  @IsOptional() @IsString() customerName?: string;
  @IsOptional() @IsString() customerAddress?: string;
  @IsOptional() @IsDateString() prebidDateTime?: string;
  @IsOptional() @IsString() prebidVenue?: string;
}

// Documents — multipart form: type, titles (JSON array, one per file, same order), files[]
export class UploadDocumentsDto {
  @IsIn(['BID_SUBMISSION', 'TEC_DOCUMENT']) type!: 'BID_SUBMISSION' | 'TEC_DOCUMENT';
  @IsOptional() @IsString() titlesJson?: string;

  titles(): string[] {
    try {
      const v = JSON.parse(this.titlesJson ?? '[]');
      return Array.isArray(v) ? v.map((x) => String(x ?? '')) : [];
    } catch {
      return [];
    }
  }
}

// Admin — hand the tender to another owner
export class SetOwnerDto {
  @IsString() ownerId!: string;
}

// Stage 2 — Tech decision
export class TechDecisionDto {
  @IsIn(['YES', 'NO', 'ON_HOLD']) decision!: 'YES' | 'NO' | 'ON_HOLD';

  @ValidateIf((o) => o.decision !== 'YES')
  @IsString()
  reason?: string;

  // On hold: review date (defaults to +3 days if omitted)
  @IsOptional() @IsDateString() reviewOn?: string;
}

// Stage 3 — Bid participation
export class BidPrepDto {
  @IsString() secondInChargeName!: string;
  @IsString() secondInChargePhone!: string;
  @IsString() coName!: string;
  @IsString() coPhone!: string;
  @IsBoolean() prebidAttending!: boolean;

  @ValidateIf((o) => o.prebidAttending === false)
  @IsString()
  prebidSkipReason?: string;

  // Employees attending; at least one person in total (employees + others) when attending
  @IsOptional() @IsArray() @IsString({ each: true })
  attendeeIds?: string[];

  // People who aren't employees, by name (e.g. from the OEM)
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true })
  otherAttendees?: string[];
}

// Stage 4 — Quotation (incl. TEC date/time and venue)
export class QuotationDto {
  @IsNumber() @Min(0) quotedPrice!: number;
  @IsDateString() tecDateTime!: string;
  @IsString() tecVenue!: string;
}

// Stage 5 — Cost price
export class BomItemDto {
  @IsString() description!: string;
  @IsOptional() @IsString() make?: string;
  @IsInt() @Min(1) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) unitCost?: number;
}
export class CostingDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => BomItemDto)
  items!: BomItemDto[];

  // Entered by Tech — NOT calculated from the BOM
  @IsNumber() @Min(0) costPrice!: number;
}

// Stage 6 — Project team + which Tech employees go to the TEC
export class TeamDto {
  @IsString() projectManagerId!: string;
  @IsArray() tecAttendeeIds!: string[]; // at least one TEC attendee in total (employees + others)
  // Names of people who aren't employees
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true }) otherTecAttendees?: string[];
}

// Stage 7a — which Sales employees go to the TEC (can be saved more than once)
export class TecAttendeesDto {
  @IsArray() salesAttendeeIds!: string[]; // at least one attendee in total (employees + others)
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(80, { each: true }) otherSalesAttendees?: string[];
}

// Stage 7b — TEC result
export class TecCompetitorDto {
  @IsString() bidderName!: string;
  @IsBoolean() qualified!: boolean;
}
export class TecResultDto {
  @IsBoolean() weQualified!: boolean;

  @ValidateIf((o) => o.weQualified === false)
  @IsString()
  disqualifyReason?: string;

  // every competitor present at the TEC, each qualified or not
  @IsArray() @ValidateNested({ each: true }) @Type(() => TecCompetitorDto)
  competitors!: TecCompetitorDto[];
}

// Stage 8 — Result: final price for every competitor
export class BidderDto {
  @IsString() bidderName!: string;
  @IsOptional() @IsBoolean() isOurCompany?: boolean;
  @IsOptional() @IsBoolean() qualified?: boolean;
  @IsOptional() @IsNumber() finalPrice?: number;
}
export class ResultDto {
  // every competitor (from the TEC list, plus any added) + our own row (added automatically if missing)
  @IsArray() @ValidateNested({ each: true }) @Type(() => BidderDto)
  bidders!: BidderDto[];
}

// Stage 8 — Order (order PDF comes as multipart file "orderDocument")
export class OrderDto {
  @IsOptional() @IsString() orderNo?: string;
  @IsDateString() orderDate!: string;
  @Type(() => Number) @IsInt() @Min(1) durationMonths!: number;
}
