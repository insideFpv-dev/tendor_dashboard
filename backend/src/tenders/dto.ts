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
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { GEM_BID_NO } from '../common/input-rules';
import { IsIndianPhone, PersonName, PlaceText, RequiredText } from '../common/validation';

// Upper limits that no real tender reaches; they catch typing mistakes (an extra zero row etc.)
const MAX_QTY = 1_000_000;
const MAX_RUPEES = 10_000_000_000_000; // ₹10 lakh crore

// Stage 1 — Sales corrects extracted fields before sending to Tech
export class UpdateBidFieldsDto {
  @IsOptional() @Matches(GEM_BID_NO, { message: 'bidNo must look like GEM/2026/B/1234567' }) bidNo?: string;
  @IsOptional() @IsDateString() bidReleaseDate?: string;
  @IsOptional() @IsDateString() bidEndDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_QTY) quantity?: number;
  @IsOptional() @RequiredText(200) itemCategory?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(MAX_RUPEES) emdAmount?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) epbgPercent?: number;
  @IsOptional() @IsInt() @Min(0) @Max(120) epbgDuration?: number;
  @IsOptional() @RequiredText(200) customerName?: string;
  @IsOptional() @RequiredText(500) customerAddress?: string;
  @IsOptional() @IsDateString() prebidDateTime?: string;
  @IsOptional() @PlaceText() prebidVenue?: string;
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
  @RequiredText(1000)
  reason?: string;

  // On hold: review date (defaults to +3 days if omitted)
  @IsOptional() @IsDateString() reviewOn?: string;
}

// Stage 3 — Bid participation
export class BidPrepDto {
  @PersonName() secondInChargeName!: string;
  @IsIndianPhone() secondInChargePhone!: string;
  @PersonName() coName!: string;
  @IsIndianPhone() coPhone!: string;
  @IsBoolean() prebidAttending!: boolean;

  @ValidateIf((o) => o.prebidAttending === false)
  @RequiredText(1000)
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
  @IsNumber() @Min(1) @Max(MAX_RUPEES) quotedPrice!: number;
  @IsDateString() tecDateTime!: string;
  @PlaceText() tecVenue!: string;
}

// Stage 5 — Cost price
export class BomItemDto {
  @RequiredText(300) description!: string;
  @IsOptional() @IsString() @MaxLength(120) make?: string;
  @IsInt() @Min(1) @Max(MAX_QTY) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) @Max(MAX_RUPEES) unitCost?: number;
}
export class CostingDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => BomItemDto)
  items!: BomItemDto[];

  // Entered by Tech — NOT calculated from the BOM
  @IsNumber() @Min(1) @Max(MAX_RUPEES) costPrice!: number;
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
  @RequiredText(150) bidderName!: string;
  @IsBoolean() qualified!: boolean;
}
export class TecResultDto {
  @IsBoolean() weQualified!: boolean;

  @ValidateIf((o) => o.weQualified === false)
  @RequiredText(1000)
  disqualifyReason?: string;

  // every competitor present at the TEC, each qualified or not
  @IsArray() @ValidateNested({ each: true }) @Type(() => TecCompetitorDto)
  competitors!: TecCompetitorDto[];
}

// Stage 8 — Result: final price for every competitor
export class BidderDto {
  @RequiredText(150) bidderName!: string;
  @IsOptional() @IsBoolean() isOurCompany?: boolean;
  @IsOptional() @IsBoolean() qualified?: boolean;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) finalPrice?: number;
}
export class ResultDto {
  // every competitor (from the TEC list, plus any added) + our own row (added automatically if missing)
  @IsArray() @ValidateNested({ each: true }) @Type(() => BidderDto)
  bidders!: BidderDto[];
}

// Stage 8 — Order (order PDF comes as multipart file "orderDocument")
export class OrderDto {
  @IsOptional() @IsString() @MaxLength(100) orderNo?: string;
  @IsDateString() orderDate!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(120) durationMonths!: number;
}

// Admin "Correct" on a finished step: same checks as the step's own form, all optional
export class CorrectionFieldsDto extends UpdateBidFieldsDto {
  @IsOptional() @PersonName() secondInChargeName?: string;
  @IsOptional() @IsIndianPhone() secondInChargePhone?: string;
  @IsOptional() @PersonName() coName?: string;
  @IsOptional() @IsIndianPhone() coPhone?: string;
  @IsOptional() @RequiredText(1000) prebidSkipReason?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) quotedPrice?: number;
  @IsOptional() @IsDateString() tecDateTime?: string;
  @IsOptional() @PlaceText() tecVenue?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) costPrice?: number;
  @IsOptional() @RequiredText(1000) disqualifyReason?: string;
  @IsOptional() @IsString() @MaxLength(100) orderNo?: string;
  @IsOptional() @IsDateString() orderDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(120) durationMonths?: number;
}
export class CorrectDto {
  @IsInt() @Min(0) @Max(9) step!: number;
  @ValidateNested() @Type(() => CorrectionFieldsDto) changes!: CorrectionFieldsDto;
  @RequiredText(1000) reason!: string;
}
