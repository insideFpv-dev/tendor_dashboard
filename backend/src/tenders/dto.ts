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

// Stage 2 — Tech decision
export class TechDecisionDto {
  @IsIn(['YES', 'NO', 'ON_HOLD']) decision!: 'YES' | 'NO' | 'ON_HOLD';

  @ValidateIf((o) => o.decision !== 'YES')
  @IsString()
  reason?: string;

  // On hold: review date (defaults to +3 days if omitted)
  @IsOptional() @IsDateString() reviewOn?: string;
}

// Stage 3 — Bid preparation
export class BidPrepDto {
  @IsString() secondInChargeName!: string;
  @IsString() secondInChargePhone!: string;
  @IsString() coName!: string;
  @IsString() coPhone!: string;
  @IsBoolean() prebidAttending!: boolean;

  @ValidateIf((o) => o.prebidAttending === false)
  @IsString()
  prebidSkipReason?: string;

  @ValidateIf((o) => o.prebidAttending === true)
  @IsArray()
  @ArrayMinSize(1)
  attendeeIds?: string[];
}

// Stage 4 — Quotation
export class QuotationDto {
  @IsNumber() @Min(0) quotedPrice!: number;
  @IsDateString() tecDateTime!: string;
}

// Stage 5 — Costing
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

// Stage 6 — Project team
export class TeamDto {
  @IsString() projectManagerId!: string;
  @IsArray() memberIds!: string[];
}

// Stage 7 — Result
export class BidderDto {
  @IsString() bidderName!: string;
  @IsOptional() @IsBoolean() isOurCompany?: boolean;
  @IsOptional() @IsNumber() finalPrice?: number;
}
export class ResultDto {
  @IsBoolean() qualified!: boolean;

  @ValidateIf((o) => o.qualified === false)
  @IsString()
  disqualifyReason?: string;

  // Competitors + our own row (added automatically if missing)
  @IsArray() @ValidateNested({ each: true }) @Type(() => BidderDto)
  bidders!: BidderDto[];
}

// Stage 8 — Order (order PDF comes as multipart file "orderDocument")
export class OrderDto {
  @IsOptional() @IsString() orderNo?: string;
  @IsDateString() orderDate!: string;
  @Type(() => Number) @IsInt() @Min(1) durationMonths!: number;
}
