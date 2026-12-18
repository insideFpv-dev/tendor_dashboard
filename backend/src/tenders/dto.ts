import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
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

// Step 1 — Sales corrects extracted fields before sending to Tech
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
  @IsOptional() @IsDateString() bidOpeningAt?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) offerValidityDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(3650) deliveryDays?: number;
  // "No pre-bid for this bid" ticked on the check form (true clears it again)
  @IsOptional() @IsBoolean() noPrebid?: boolean;
}

// Documents — multipart form: type, titles (JSON array, one per file, same order), files[]
export class UploadDocumentsDto {
  @IsIn(['BID_SUBMISSION', 'TEC_DOCUMENT', 'CORRIGENDUM', 'REPRESENTATION_LETTER']) type!: 'BID_SUBMISSION' | 'TEC_DOCUMENT' | 'CORRIGENDUM' | 'REPRESENTATION_LETTER';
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

export class CoWorkersDto {
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) userIds!: string[];
}

export class TechAssigneeDto {
  @IsOptional() @IsString() userId?: string | null;
}

/** Bids list: give the selected bids a new owner; optionally switch off the person who left */
export class BulkOwnerDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2500) @IsString({ each: true }) ids!: string[];
  @IsString() ownerId!: string;
  @IsOptional() @IsString() deactivateUserId?: string;
}

export class BulkTeamDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2500) @IsString({ each: true }) ids!: string[];
  @IsString() userId!: string;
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
  @IsOptional() @IsDateString() tecDateTo?: string;
  @IsOptional() @PlaceText() tecVenue?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(MAX_RUPEES) costPrice?: number;
  @IsOptional() @RequiredText(1000) disqualifyReason?: string;
}
export class CorrectDto {
  @IsInt() @Min(1) @Max(16) step!: number;
  @ValidateNested() @Type(() => CorrectionFieldsDto) changes!: CorrectionFieldsDto;
  @RequiredText(1000) reason!: string;
}

/** The Google Drive folder with the application documents; empty clears it */
export class AppDriveDto {
  @IsOptional() @IsString() @MaxLength(500)
  url?: string;
}
